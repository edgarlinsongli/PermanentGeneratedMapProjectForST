const SECONDARY_PARSER_SETTINGS_KEY = 'settings';
const SECONDARY_PARSER_PANEL_ID = 'mvu-secondary-parser-settings';
const SECONDARY_PARSER_BUTTON_RUN = '运行二次变量解析';
const SECONDARY_PARSER_BUTTON_PREVIEW = '预览二次解析条目';
const SECONDARY_PARSER_LEGACY_BUTTON_MODELS = '获取二次解析模型';
const SECONDARY_PARSER_DEFAULT_SETTINGS = {
  auto_run: true,
  use_custom_api: false,
  use_tavern_preset: false,
  include_world_info_before: false,
  include_world_info_after: false,
  include_tavern_user_input: false,
  apiurl: '',
  key: '',
  model: '',
  source: 'openai',
  plot_keywords: ['[mvu_plot]'],
  update_keywords: ['[mvu_update]'],
  extra_directive: [
    '你现在执行的是二次变量解析，而不是正文续写。',
    '不要输出<thinking>、<content>、正文、寒暄、解释性前言。',
    '不要沿用预设里的思维链任务，不要补写故事。',
    '如果目标文本中已经包含旧的 <UpdateVariable>，把它视为待复核对象，不要照抄。',
    '只输出一个 <UpdateVariable>...</UpdateVariable> 块。',
  ].join('\n'),
};
const SECONDARY_PARSER_RUNTIME = {
  awaiting_primary_update: false,
  awaiting_primary_deadline: 0,
  running: false,
  self_applying: false,
  suppress_generation_event_until: 0,
  last_handled_key: '',
  last_status: '尚未运行。',
  last_preview: [],
  last_models: [],
  last_result_excerpt: '',
};

function loadSecondaryParserSettings() {
  const variables = getVariables({ type: 'script' }) || {};
  return _.merge({}, SECONDARY_PARSER_DEFAULT_SETTINGS, variables[SECONDARY_PARSER_SETTINGS_KEY] || {});
}

function saveSecondaryParserSettings(patch) {
  updateVariablesWith(variables => {
    const next = _.merge({}, SECONDARY_PARSER_DEFAULT_SETTINGS, variables[SECONDARY_PARSER_SETTINGS_KEY] || {}, patch);
    variables[SECONDARY_PARSER_SETTINGS_KEY] = next;
    return variables;
  }, { type: 'script' });
  return loadSecondaryParserSettings();
}

function getSecondaryParserScriptDomId() {
  try {
    if (typeof getScriptId === 'function') {
      return getScriptId();
    }
  } catch (error) {
    void error;
  }
  return `script_${getScriptName()}`;
}

function getEntryLabel(entry) {
  return String(entry?.comment || entry?.name || '').trim();
}

function normalizeKeywords(value) {
  if (Array.isArray(value)) {
    return value.map(item => String(item || '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split('\n')
      .map(item => item.trim())
      .filter(Boolean);
  }
  return [];
}

function matchesKeywordList(text, keywords) {
  const plain = String(text || '');
  return keywords.some(keyword => plain.includes(keyword));
}

function isPlotEntry(entry, settings) {
  const label = getEntryLabel(entry);
  if (!label) {
    return false;
  }
  return matchesKeywordList(label, normalizeKeywords(settings.plot_keywords));
}

function isUpdateEntry(entry, settings) {
  const label = getEntryLabel(entry);
  return matchesKeywordList(label, normalizeKeywords(settings.update_keywords));
}

function normalizeTemplate(source) {
  return String(source || '').replaceAll('<%_', '<%').replaceAll('_%>', '%>');
}

function hasLodashTemplateSyntax(source) {
  const plain = String(source || '');
  return plain.includes('<%') || plain.includes('%>');
}

function buildTemplateGetvar(variables) {
  return function getvar(path, option = {}) {
    const value = _.get(variables, path);
    if (value === undefined) {
      return option && typeof option === 'object' ? option.defaults : undefined;
    }
    return value;
  };
}

function renderPromptTemplate(source, variables) {
  const normalized = normalizeTemplate(source);
  if (!hasLodashTemplateSyntax(normalized)) {
    return String(source || '').trim();
  }
  const compiled = _.template(normalized, {
    escape: /<%-([\s\S]+?)%>/g,
    evaluate: /<%([\s\S]+?)%>/g,
    imports: {
      _,
      JSON,
      Math,
      Number,
      String,
      Object,
      Array,
      Boolean,
    },
    interpolate: /<%=([\s\S]+?)%>/g,
  });
  return String(compiled({ getvar: buildTemplateGetvar(variables) }) || '').trim();
}

function buildTargetReplyContent(targetReply) {
  return `<TargetReply>\n${targetReply}\n</TargetReply>`;
}

function extractTargetReply(message) {
  const raw = String(message || '');
  const contentMatches = [...raw.matchAll(/<content>([\s\S]*?)<\/content>/gi)]
    .map(match => match[1].trim())
    .filter(Boolean);
  if (contentMatches.length > 0) {
    return contentMatches.join('\n\n');
  }
  return raw
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<StatusPlaceHolderImpl\s*\/>/gi, '')
    .replace(/<MapPlaceHolderImpl\s*\/>/gi, '')
    .trim();
}

function hashText(text) {
  let hash = 0;
  const plain = String(text || '');
  for (let i = 0; i < plain.length; i += 1) {
    hash = (hash * 31 + plain.charCodeAt(i)) >>> 0;
  }
  return String(hash);
}

function setSecondaryParserStatus(message) {
  SECONDARY_PARSER_RUNTIME.last_status = String(message || '').trim() || '无状态信息。';
  refreshSecondaryParserPanel();
}

function isSecondaryParserGenerationEventSuppressed() {
  return Date.now() < Number(SECONDARY_PARSER_RUNTIME.suppress_generation_event_until || 0);
}

function truncateText(text, limit = 600) {
  const plain = String(text || '').trim();
  if (plain.length <= limit) {
    return plain;
  }
  return `${plain.slice(0, limit)} ...`;
}

function sanitizeApiUrlInput(apiurl) {
  const raw = String(apiurl || '')
    .replace(/[\u0000-\u001F\u007F]/gu, '')
    .replace(/[\u200B-\u200D\uFEFF]/gu, '')
    .replace(/\u00A0/gu, ' ')
    .trim();
  if (!raw) {
    return '';
  }
  const firstToken = raw.split(/\s+/u).filter(Boolean)[0] || '';
  const unwrapped = String(firstToken)
    .replace(/^['"`“”‘’<]+/gu, '')
    .replace(/['"`“”‘’>]+$/gu, '')
    .replace(/\s+/gu, '')
    .trim();
  if (!unwrapped) {
    return '';
  }
  if (/^https?:\/\//i.test(unwrapped)) {
    return unwrapped;
  }
  if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:[/:?#]|$)/i.test(unwrapped)) {
    return `https://${unwrapped}`;
  }
  return unwrapped;
}

function toCanonicalHttpUrl(value) {
  const sanitized = sanitizeApiUrlInput(value);
  if (!sanitized) {
    return '';
  }
  try {
    return new URL(sanitized).toString();
  } catch (_error) {
    return sanitized;
  }
}

function normalizeOpenAiLikeApiUrl(apiurl) {
  const normalized = toCanonicalHttpUrl(apiurl);
  if (!normalized) {
    return '';
  }

  const match = normalized.match(/^([^?#]*?)(\?[^#]*)?(#.*)?$/);
  const base = String(match?.[1] || '').replace(/\/+$/g, '');
  const search = match?.[2] || '';
  if (!base) {
    return '';
  }

  if (/\/chat\/completions$/i.test(base)) {
    return `${base}${search}`;
  }
  if (/\/models$/i.test(base)) {
    return `${base.replace(/\/models$/i, '/chat/completions')}${search}`;
  }
  if (/\/v\d+(?:beta)?(?:\.\d+)?$/i.test(base)) {
    return `${base}/chat/completions${search}`;
  }

  return `${base}${search}`;
}

function buildSecondaryParserCustomApi(settings) {
  const source = String(settings.source || '').trim() || 'openai';
  const rawApiurl = sanitizeApiUrlInput(settings.apiurl);
  const apiurl = source.toLowerCase() === 'openai'
    ? normalizeOpenAiLikeApiUrl(rawApiurl)
    : rawApiurl;
  return {
    apiurl,
    key: String(settings.key || '').trim() || undefined,
    model: String(settings.model || '').trim(),
    source,
  };
}

function normalizeModelList(models) {
  return _.uniq(
    (Array.isArray(models) ? models : [])
      .map(item => String(item || '').trim())
      .filter(Boolean),
  );
}

async function collectBoundWorldbookNames() {
  const worldbooks = [];
  const charLorebooks = TavernHelper.getCharLorebooks?.() || {};
  if (charLorebooks.primary) {
    worldbooks.push(charLorebooks.primary);
  }
  if (Array.isArray(charLorebooks.additional)) {
    worldbooks.push(...charLorebooks.additional);
  }
  try {
    const chatLorebook = TavernHelper.getChatLorebook?.();
    if (typeof chatLorebook === 'string' && chatLorebook.trim()) {
      worldbooks.push(chatLorebook.trim());
    }
  } catch (error) {
    void error;
  }
  const globalWorldbooks = TavernHelper.getGlobalWorldbookNames?.() || [];
  worldbooks.push(...globalWorldbooks);
  return _.uniq(worldbooks.filter(Boolean));
}

async function collectSecondaryPromptEntries(settings) {
  const worldbooks = await collectBoundWorldbookNames();
  const promptEntries = [];
  const preview = [];

  for (const worldbookName of worldbooks) {
    let entries = [];
    try {
      entries = await TavernHelper.getLorebookEntries(worldbookName);
    } catch (error) {
      preview.push(`[读取失败] ${worldbookName}: ${String(error)}`);
      continue;
    }

    const enabledContextEntries = entries.filter(entry => entry.enabled && !isPlotEntry(entry, settings));
    const disabledKeywordEntries = entries.filter(entry => !entry.enabled && isUpdateEntry(entry, settings));
    const mergedEntries = [...enabledContextEntries, ...disabledKeywordEntries];

    mergedEntries
      .sort((left, right) => Number(left?.display_index || 0) - Number(right?.display_index || 0))
      .forEach(entry => {
        const label = getEntryLabel(entry) || '(未命名条目)';
        preview.push(`${worldbookName} / ${label}`);
        promptEntries.push({
          worldbook: worldbookName,
          label,
          raw: entry,
        });
      });
  }

  SECONDARY_PARSER_RUNTIME.last_preview = preview;
  refreshSecondaryParserPanel();
  return promptEntries;
}

function buildPromptMessages(entries, settings, targetReply, variables) {
  const orderedPrompts = [];
  if (settings.use_tavern_preset) {
    orderedPrompts.push(...getSecondaryParserBuiltinPromptOrder(settings));
  }
  orderedPrompts.push(
    ...buildSecondarySystemPrompts(entries, settings, variables).map(content => ({
      role: 'system',
      content,
    })),
  );
  if (settings.use_tavern_preset && settings.include_tavern_user_input) {
    orderedPrompts.push('user_input');
  }
  orderedPrompts.push({
    role: 'user',
    content: buildTargetReplyContent(targetReply),
  });
  return orderedPrompts;
}

function buildSecondarySystemPrompts(entries, settings, variables) {
  const prompts = [];

  for (const entry of entries) {
    const rendered = renderPromptTemplate(entry.raw.content || '', variables);
    if (!rendered) {
      continue;
    }
    prompts.push(rendered);
  }

  if (settings.extra_directive) {
    prompts.push(String(settings.extra_directive).trim());
  }

  return prompts.filter(Boolean);
}

function getSecondaryParserBuiltinPromptOrder(settings) {
  const builtinOrder = Array.isArray(globalThis.builtin_prompt_default_order)
    ? globalThis.builtin_prompt_default_order
    : typeof builtin_prompt_default_order !== 'undefined' && Array.isArray(builtin_prompt_default_order)
      ? builtin_prompt_default_order
      : [
          'persona_description',
          'char_description',
          'char_personality',
          'scenario',
          'dialogue_examples',
          'chat_history',
        ];

  return builtinOrder.filter(
    prompt =>
      typeof prompt === 'string'
      && (prompt !== 'world_info_before' || settings.include_world_info_before)
      && (prompt !== 'world_info_after' || settings.include_world_info_after)
      && prompt !== 'user_input',
  );
}

function readPanelSettings() {
  const $panel = $(`#${SECONDARY_PARSER_PANEL_ID}`);
  if ($panel.length === 0) {
    return loadSecondaryParserSettings();
  }
  return {
    auto_run: $panel.find('[name="auto_run"]').prop('checked'),
    use_custom_api: $panel.find('[name="use_custom_api"]').prop('checked'),
    use_tavern_preset: $panel.find('[name="use_tavern_preset"]').prop('checked'),
    include_world_info_before: $panel.find('[name="include_world_info_before"]').prop('checked'),
    include_world_info_after: $panel.find('[name="include_world_info_after"]').prop('checked'),
    include_tavern_user_input: $panel.find('[name="include_tavern_user_input"]').prop('checked'),
    apiurl: String($panel.find('[name="apiurl"]').val() || '').trim(),
    key: String($panel.find('[name="key"]').val() || '').trim(),
    model: String($panel.find('[name="model"]').val() || '').trim(),
    source: String($panel.find('[name="source"]').val() || '').trim() || 'openai',
    plot_keywords: normalizeKeywords($panel.find('[name="plot_keywords"]').val()),
    update_keywords: normalizeKeywords($panel.find('[name="update_keywords"]').val()),
    extra_directive: String($panel.find('[name="extra_directive"]').val() || '').trim(),
  };
}

function applySettingsToPanel(settings) {
  const $panel = $(`#${SECONDARY_PARSER_PANEL_ID}`);
  if ($panel.length === 0) {
    return;
  }
  $panel.find('[name="auto_run"]').prop('checked', Boolean(settings.auto_run));
  $panel.find('[name="use_custom_api"]').prop('checked', Boolean(settings.use_custom_api));
  $panel.find('[name="use_tavern_preset"]').prop('checked', Boolean(settings.use_tavern_preset));
  $panel.find('[name="include_world_info_before"]').prop('checked', Boolean(settings.include_world_info_before));
  $panel.find('[name="include_world_info_after"]').prop('checked', Boolean(settings.include_world_info_after));
  $panel.find('[name="include_tavern_user_input"]').prop('checked', Boolean(settings.include_tavern_user_input));
  $panel.find('[name="apiurl"]').val(settings.apiurl || '');
  $panel.find('[name="key"]').val(settings.key || '');
  $panel.find('[name="model"]').val(settings.model || '');
  $panel.find('[name="source"]').val(settings.source || 'openai');
  $panel.find('[name="plot_keywords"]').val(normalizeKeywords(settings.plot_keywords).join('\n'));
  $panel.find('[name="update_keywords"]').val(normalizeKeywords(settings.update_keywords).join('\n'));
  $panel.find('[name="extra_directive"]').val(settings.extra_directive || '');
}

function refreshSecondaryParserPanel() {
  const $panel = $(`#${SECONDARY_PARSER_PANEL_ID}`);
  if ($panel.length === 0) {
    return;
  }
  syncTavernPresetOptions($panel);
  $panel.find('[data-role="status"]').text(SECONDARY_PARSER_RUNTIME.last_status);
  $panel.find('[data-role="preview"]').val(SECONDARY_PARSER_RUNTIME.last_preview.join('\n'));
  $panel.find('[data-role="result_excerpt"]').val(SECONDARY_PARSER_RUNTIME.last_result_excerpt);
  if ($panel.find('[data-role="model_picker"]').is(':visible')) {
    renderModelPicker($panel);
  }
}

function getFilteredModelItems(query) {
  const keyword = String(query || '').trim().toLowerCase();
  if (!keyword) {
    return [...SECONDARY_PARSER_RUNTIME.last_models];
  }
  return SECONDARY_PARSER_RUNTIME.last_models.filter(model => String(model).toLowerCase().includes(keyword));
}

function renderModelPicker($panel) {
  const $picker = $panel.find('[data-role="model_picker"]');
  if ($picker.length === 0) {
    return;
  }

  const query = String($panel.find('[name="model"]').val() || '');
  const filteredModels = getFilteredModelItems(query);
  $picker.empty();
  $picker.append(
    $('<div/>', {
      style:
        'display:flex; align-items:center; justify-content:space-between; gap: 8px; padding: 8px 10px; position: sticky; top: 0; z-index: 1; background: inherit; border-bottom: 1px solid rgba(255,255,255,0.08);',
    }).append(
      $('<div/>', {
        style: 'opacity: 0.75;',
        text: `模型列表（${filteredModels.length}/${SECONDARY_PARSER_RUNTIME.last_models.length}）`,
      }),
      $('<button/>', {
        type: 'button',
        'data-role': 'model_close',
        class: 'menu_button',
        style: 'padding: 4px 8px; min-width: auto;',
        text: '关闭',
      }),
    ),
  );

  if (SECONDARY_PARSER_RUNTIME.last_models.length === 0) {
    $picker.append(
      $('<div/>', {
        'data-role': 'model_empty',
        style: 'padding: 8px 10px; opacity: 0.7;',
        text: '暂无已读取的模型列表。',
      }),
    );
    return;
  }

  if (filteredModels.length === 0) {
    $picker.append(
      $('<div/>', {
        'data-role': 'model_empty',
        style: 'padding: 8px 10px; opacity: 0.7;',
        text: '没有匹配的模型。',
      }),
    );
    return;
  }

  filteredModels.forEach(model => {
    $picker.append(
      $('<div/>', {
        'data-role': 'model_option',
        'data-model': model,
        style: 'padding: 8px 10px; cursor: pointer; border-top: 1px solid rgba(255,255,255,0.08);',
        text: model,
      }),
    );
  });
}

function syncModelPickerButton($panel) {
  const $button = $panel.find('[data-action="models"]');
  if ($button.length === 0) {
    return;
  }
  $button.val($panel.find('[data-role="model_picker"]').is(':visible') ? '关闭列表' : '读取列表');
}

function showModelPicker($panel) {
  const $picker = $panel.find('[data-role="model_picker"]');
  if ($picker.length === 0) {
    return;
  }
  renderModelPicker($panel);
  $picker.show();
  syncModelPickerButton($panel);
}

function hideModelPicker($panel) {
  $panel.find('[data-role="model_picker"]').hide();
  syncModelPickerButton($panel);
}

function syncTavernPresetOptions($panel) {
  const enabled = $panel.find('[name="use_tavern_preset"]').prop('checked');
  $panel.find('[data-role="tavern_prompt_option"]').css('opacity', enabled ? '1' : '0.6');
  $panel.find('[data-role="tavern_prompt_option"] input').prop('disabled', !enabled);
}

function splitApiUrlParts(apiurl) {
  const match = toCanonicalHttpUrl(apiurl)
    .match(/^([^?#]*?)(\?[^#]*)?(#.*)?$/);
  return {
    base: String(match?.[1] || '').replace(/\/+$/g, ''),
    search: match?.[2] || '',
  };
}

function buildModelListUrls(apiurl) {
  const { base, search } = splitApiUrlParts(apiurl);
  const urls = [];
  const push = value => {
    const normalized = String(value || '').trim().replace(/\/+$/g, '');
    if (!normalized) {
      return;
    }
    const fullUrl = `${normalized}${search}`;
    if (/\/models(?:\?|$)/i.test(fullUrl) && !urls.includes(fullUrl)) {
      urls.push(fullUrl);
    }
  };

  if (!base) {
    return urls;
  }

  push(base.replace(/\/chat\/completions$/i, '/models'));
  push(base.replace(/\/completions$/i, '/models'));
  push(base.replace(/\/responses$/i, '/models'));
  push(base.replace(/\/embeddings$/i, '/models'));
  push(base.replace(/\/messages$/i, '/models'));
  push(base);
  push(`${base}/models`);

  if (!/\/v\d+(?:beta)?(?:\.\d+)?(?:$|\/)/i.test(base)) {
    push(`${base}/v1/models`);
  }

  return urls;
}

function collectModelArrays(payload, collector, depth = 0) {
  if (!payload || depth > 6 || typeof payload !== 'object') {
    return;
  }

  if (Array.isArray(payload)) {
    collector.push(payload);
    return;
  }

  ['data', 'models', 'results', 'items', 'list'].forEach(key => {
    const value = payload[key];
    if (Array.isArray(value)) {
      collector.push(value);
      return;
    }
    collectModelArrays(value, collector, depth + 1);
  });
}

function extractModelIds(payload) {
  const candidates = [];
  if (Array.isArray(payload)) {
    candidates.push(payload);
  } else {
    collectModelArrays(payload, candidates);
  }

  return normalizeModelList(
    candidates.flatMap(items =>
      items.map(item => {
        if (typeof item === 'string') {
          return item;
        }
        if (item && typeof item === 'object') {
          return item.id || item.name || item.model || item.slug || item.value || '';
        }
        return '';
      }),
    ),
  );
}

function getResponseErrorDetail(response, payload, text) {
  const status = `${response.status} ${response.statusText}`.trim();
  const detail =
    payload?.error?.message ||
    payload?.message ||
    payload?.msg ||
    payload?.detail ||
    (typeof payload?.error === 'string' ? payload.error : '') ||
    truncateText(text, 240);
  return detail ? `${status}: ${detail}` : status;
}

function getPayloadErrorDetail(payload) {
  return (
    payload?.error?.message ||
    payload?.message ||
    payload?.msg ||
    payload?.detail ||
    (typeof payload?.error === 'string' ? payload.error : '')
  );
}

function buildModelListHeaderCandidates(key) {
  const normalizedKey = String(key || '').trim();
  const baseHeaders = {
    Accept: 'application/json',
  };

  if (!normalizedKey) {
    return [{ label: 'no_auth', headers: baseHeaders }];
  }

  return [
    {
      label: 'authorization',
      headers: {
        ...baseHeaders,
        Authorization: `Bearer ${normalizedKey}`,
      },
    },
    {
      label: 'x-api-key',
      headers: {
        ...baseHeaders,
        'x-api-key': normalizedKey,
      },
    },
    {
      label: 'api-key',
      headers: {
        ...baseHeaders,
        'api-key': normalizedKey,
      },
    },
  ];
}

async function requestModelListFromUrlWithHeaders(url, headers) {
  const requestUrl = toCanonicalHttpUrl(url);
  if (!/^https?:\/\//i.test(requestUrl)) {
    throw new Error(`模型列表 URL 非法：${JSON.stringify(String(url || ''))}`);
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 15_000) : null;

  let response;
  try {
    response = await fetch(requestUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller?.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('请求模型列表超时。');
    }
    throw error;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }

  const text = await response.text();

  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch (error) {
      if (response.ok) {
        throw new Error(`接口返回的不是 JSON：${truncateText(text, 240) || '空响应'}`);
      }
    }
  }

  if (!response.ok) {
    throw new Error(getResponseErrorDetail(response, payload, text));
  }

  const models = extractModelIds(payload);
  const detail = getPayloadErrorDetail(payload);
  if (models.length === 0 && detail) {
    throw new Error(detail);
  }

  return models;
}

async function requestModelListFromUrl(url, key) {
  const failures = [];
  let emptyResult = null;

  for (const candidate of buildModelListHeaderCandidates(key)) {
    try {
      const models = await requestModelListFromUrlWithHeaders(url, candidate.headers);
      if (models.length > 0) {
        return models;
      }
      if (!emptyResult) {
        emptyResult = models;
      }
    } catch (error) {
      failures.push(`${candidate.label} -> ${String(error)}`);
    }
  }

  if (emptyResult) {
    return emptyResult;
  }

  throw new Error(failures.join('\n'));
}

async function fetchModelListFromApi(settings) {
  const customApi = buildSecondaryParserCustomApi(settings);
  const urls = buildModelListUrls(customApi.apiurl);
  if (urls.length === 0) {
    throw new Error('API URL 为空。');
  }

  const failures = [];
  let fallbackReachable = null;

  if (typeof getModelList === 'function') {
    try {
      const models = normalizeModelList(
        await getModelList({
          apiurl: customApi.apiurl,
          key: customApi.key,
        }),
      );
      if (models.length > 0) {
        return { url: customApi.apiurl, models, via: 'builtin' };
      }
      fallbackReachable = { url: customApi.apiurl, models, via: 'builtin' };
      failures.push('内置 getModelList 返回了空列表。');
    } catch (error) {
      failures.push(`内置 getModelList -> ${String(error)}`);
    }
  }

  for (const url of urls) {
    try {
      const models = await requestModelListFromUrl(url, customApi.key || '');
      if (models.length > 0) {
        return { url, models, via: 'http' };
      }
      if (!fallbackReachable) {
        fallbackReachable = { url, models, via: 'http' };
      }
      failures.push(`${url} -> 接口可达，但没有解析到模型列表。`);
    } catch (error) {
      failures.push(`${url} -> ${String(error)}`);
    }
  }

  if (fallbackReachable) {
    return fallbackReachable;
  }

  throw new Error(`尝试以下地址后仍失败：\n${failures.join('\n')}`);
}

function buildConnectionTestPrompts() {
  return [
    {
      role: 'system',
      content: '这只是连通性测试。不要续写，不要解释，只回复 OK。',
    },
    {
      role: 'user',
      content: '请只回复 OK。',
    },
  ];
}

function isModelInList(model, models) {
  const target = String(model || '').trim().toLowerCase();
  if (!target) {
    return false;
  }
  return normalizeModelList(models).some(item => item.toLowerCase() === target);
}

async function testSecondaryParserConnection(settings) {
  const customApi = buildSecondaryParserCustomApi(settings);
  if (!customApi.apiurl) {
    throw new Error('API URL 为空。');
  }

  if (!customApi.model) {
    const modelResult = await fetchModelListFromApi(settings);
    return {
      ok: modelResult.models.length > 0,
      mode: 'models',
      ...modelResult,
    };
  }

  SECONDARY_PARSER_RUNTIME.suppress_generation_event_until = Date.now() + 30_000;
  try {
    const responseText = await generateRaw({
      ordered_prompts: buildConnectionTestPrompts(),
      should_stream: false,
      should_silence: true,
      generation_id: `mvu-secondary-connection-${Date.now()}`,
      custom_api: customApi,
    });
    return {
      ok: true,
      mode: 'generate',
      model: customApi.model,
      text: responseText,
    };
  } catch (error) {
    try {
      const modelResult = await fetchModelListFromApi(settings);
      return {
        ok: false,
        mode: 'generate',
        model: customApi.model,
        error,
        fallback: modelResult,
      };
    } catch (fallbackError) {
      throw new Error(`模型调用失败：${String(error)}\n模型列表校验也失败：${String(fallbackError)}`);
    }
  } finally {
    SECONDARY_PARSER_RUNTIME.suppress_generation_event_until = Date.now() + 1_500;
  }
}

function mountSecondaryParserPanel() {
  const scriptDomId = getSecondaryParserScriptDomId();
  $(`[script_id="${scriptDomId}"]#${SECONDARY_PARSER_PANEL_ID}`).remove();

  const $panel = $(`
    <div id="${SECONDARY_PARSER_PANEL_ID}" script_id="${scriptDomId}" class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header">
        <b>二次变量解析</b>
        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
      </div>
      <div class="inline-drawer-content">
        <div class="flex-container" style="gap: 8px; flex-wrap: wrap; margin-bottom: 8px;">
          <label style="display:flex; align-items:center; gap:6px;">
            <input type="checkbox" name="auto_run">
            自动等待正文结束，变量更新后再开始
          </label>
          <label style="display:flex; align-items:center; gap:6px;">
            <input type="checkbox" name="use_custom_api">
            本脚本使用自定义 API
          </label>
          <label style="display:flex; align-items:center; gap:6px;">
            <input type="checkbox" name="use_tavern_preset">
            在提示词中混入酒馆内置预设
          </label>
        </div>
        <div class="flex-container" style="gap: 8px; flex-wrap: wrap; margin: -2px 0 8px 22px;">
          <label data-role="tavern_prompt_option" style="display:flex; align-items:center; gap:6px;">
            <input type="checkbox" name="include_world_info_before">
            确认包含 world_info_before
          </label>
          <label data-role="tavern_prompt_option" style="display:flex; align-items:center; gap:6px;">
            <input type="checkbox" name="include_world_info_after">
            确认包含 world_info_after
          </label>
          <label data-role="tavern_prompt_option" style="display:flex; align-items:center; gap:6px;">
            <input type="checkbox" name="include_tavern_user_input">
            确认包含原始 user_input
          </label>
        </div>
        <label>API URL</label>
        <input class="text_pole" name="apiurl" type="text" placeholder="https://your-api.example/v1">
        <label>API Key</label>
        <input class="text_pole" name="key" type="password" placeholder="可留空">
        <div data-role="model_picker_wrap" style="position: relative;">
          <label>Model</label>
          <div class="flex-container" style="gap: 8px; align-items: center;">
            <input class="text_pole" name="model" type="text" placeholder="gpt-4.1 / gemini-2.5-pro ..." style="flex: 1 1 auto;">
            <input class="menu_button" data-action="models" type="button" value="读取列表">
            <input class="menu_button" data-action="test_connection" type="button" value="测试连接">
          </div>
          <div data-role="model_picker" style="display: none; position: absolute; left: 0; right: 0; z-index: 2000; max-height: 240px; overflow-y: auto; margin-top: 4px; border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; background: var(--SmartThemeBlurTintColor, var(--SmartThemeBodyColor, #111)); box-shadow: 0 8px 24px rgba(0,0,0,0.22);"></div>
        </div>
        <label>Source</label>
        <input class="text_pole" name="source" type="text" placeholder="openai">
        <label>排除有关键字的，开启的世界书条目（每行一个）</label>
        <textarea class="text_pole" name="plot_keywords" rows="2"></textarea>
        <label>添加有关键字的，关闭的世界书条目（每行一个）</label>
        <textarea class="text_pole" name="update_keywords" rows="2"></textarea>
        <label>附加提示词，指令</label>
        <textarea class="text_pole" name="extra_directive" rows="6"></textarea>
        <div class="flex-container" style="gap: 8px; flex-wrap: wrap; margin: 8px 0;">
          <input class="menu_button" data-action="save" type="button" value="保存设置">
          <input class="menu_button" data-action="preview" type="button" value="预览条目">
          <input class="menu_button" data-action="run" type="button" value="立即复核">
        </div>
        <label>状态</label>
        <div data-role="status" style="white-space: pre-wrap; min-height: 36px; margin-bottom: 8px;"></div>
        <label>本次将注入的条目</label>
        <textarea class="text_pole" data-role="preview" rows="6" readonly></textarea>
        <label>最近一次二次解析结果摘录</label>
        <textarea class="text_pole" data-role="result_excerpt" rows="8" readonly></textarea>
      </div>
    </div>
  `);

  $panel.on('click', '[data-action="save"]', () => {
    const settings = saveSecondaryParserSettings(readPanelSettings());
    applySettingsToPanel(settings);
    setSecondaryParserStatus('设置已保存。');
    toastr.success('二次变量解析设置已保存');
  });

  $panel.on('click', '[data-action="models"]', () => {
    if ($panel.find('[data-role="model_picker"]').is(':visible')) {
      hideModelPicker($panel);
      return;
    }
    void secondaryParserLoadModels();
  });

  $panel.on('click', '[data-action="test_connection"]', () => {
    void secondaryParserTestConnection();
  });

  $panel.on('click', '[data-action="preview"]', () => {
    void secondaryParserPreviewEntries();
  });

  $panel.on('click', '[data-action="run"]', () => {
    void runSecondaryVariableParse({ manual: true, reason: 'panel' });
  });

  $panel.on('change', '[name="use_tavern_preset"]', () => {
    syncTavernPresetOptions($panel);
  });

  $panel.on('focus click input', '[name="model"]', () => {
    showModelPicker($panel);
  });

  $panel.on('mousedown', '[data-role="model_option"]', event => {
    event.preventDefault();
    const model = String($(event.currentTarget).data('model') || '').trim();
    if (!model) {
      return;
    }
    $panel.find('[name="model"]').val(model);
    hideModelPicker($panel);
  });

  $panel.on('mousedown click', '[data-role="model_close"]', event => {
    event.preventDefault();
    hideModelPicker($panel);
  });

  $(document)
    .off('mousedown.mvuSecondaryParserModelPicker')
    .on('mousedown.mvuSecondaryParserModelPicker', event => {
      if ($(event.target).closest(`#${SECONDARY_PARSER_PANEL_ID} [data-role="model_picker_wrap"]`).length === 0) {
        hideModelPicker($panel);
      }
    });

  $('#extensions_settings2').append($panel);
  applySettingsToPanel(loadSecondaryParserSettings());
  refreshSecondaryParserPanel();
  syncModelPickerButton($panel);
}

async function secondaryParserLoadModels() {
  const settings = saveSecondaryParserSettings(readPanelSettings());
  if (!settings.apiurl) {
    setSecondaryParserStatus('自定义 API URL 为空。');
    toastr.warning('请先填写 API URL');
    return;
  }

  try {
    const { url, models } = await fetchModelListFromApi(settings);
    SECONDARY_PARSER_RUNTIME.last_models = models;
    if (models.length > 0) {
      setSecondaryParserStatus(`已从 ${url} 获取 ${models.length} 个模型。`);
    } else {
      setSecondaryParserStatus(`已连接到 ${url}，但没有解析到可用模型。`);
    }
    refreshSecondaryParserPanel();
    if (models.length > 0) {
      showModelPicker($(`#${SECONDARY_PARSER_PANEL_ID}`));
      toastr.success(`获取模型列表成功，共 ${models.length} 个模型`);
    } else {
      hideModelPicker($(`#${SECONDARY_PARSER_PANEL_ID}`));
      toastr.warning('接口可达，但没有解析到模型列表');
    }
  } catch (error) {
    setSecondaryParserStatus(`获取模型列表失败：${String(error)}`);
    toastr.error(`获取模型列表失败：${String(error)}`);
  }
}

async function secondaryParserTestConnection() {
  const settings = saveSecondaryParserSettings(readPanelSettings());
  if (!settings.apiurl) {
    setSecondaryParserStatus('自定义 API URL 为空。');
    toastr.warning('请先填写 API URL');
    return null;
  }

  try {
    const result = await testSecondaryParserConnection(settings);
    if (result.mode === 'generate' && result.ok) {
      const excerpt = truncateText(result.text, 160) || '(空响应)';
      setSecondaryParserStatus(`连接测试成功：模型 ${result.model} 返回 ${excerpt}`);
      toastr.success('连接测试成功');
      return result;
    }

    if (result.mode === 'generate' && !result.ok) {
      const models = result.fallback?.models || [];
      SECONDARY_PARSER_RUNTIME.last_models = models;
      refreshSecondaryParserPanel();
      const hint = models.length === 0
        ? '接口可达，但没有解析到模型列表。'
        : isModelInList(result.model, models)
          ? `接口可达，并且返回了 ${models.length} 个模型；请检查 Source 或上游兼容性。`
          : `接口可达，并且返回了 ${models.length} 个模型；当前填写的 Model 不在列表中。`;
      setSecondaryParserStatus(`模型调用失败：${String(result.error)}\n${hint}`);
      toastr.warning('接口可达，但模型调用失败');
      return result;
    }

    SECONDARY_PARSER_RUNTIME.last_models = result.models;
    refreshSecondaryParserPanel();
    if (result.models.length > 0) {
      showModelPicker($(`#${SECONDARY_PARSER_PANEL_ID}`));
      setSecondaryParserStatus(`连接测试成功：已从 ${result.url} 读取 ${result.models.length} 个模型。`);
      toastr.success('连接测试成功');
    } else {
      hideModelPicker($(`#${SECONDARY_PARSER_PANEL_ID}`));
      setSecondaryParserStatus(`已连接到 ${result.url}，但没有解析到可用模型。`);
      toastr.warning('接口可达，但没有解析到模型列表');
    }
    return result;
  } catch (error) {
    const message = `连接测试失败：${String(error)}`;
    setSecondaryParserStatus(message);
    toastr.error(message);
    return null;
  }
}

async function secondaryParserPreviewEntries() {
  try {
    const settings = saveSecondaryParserSettings(readPanelSettings());
    const entries = await collectSecondaryPromptEntries(settings);
    setSecondaryParserStatus(`当前将注入 ${entries.length} 个条目。`);
    if (entries.length === 0) {
      toastr.warning('没有找到可注入的二次解析条目');
    } else {
      toastr.success(`已预览 ${entries.length} 个条目`);
    }
  } catch (error) {
    setSecondaryParserStatus(`预览条目失败：${String(error)}`);
    toastr.error(`预览条目失败：${String(error)}`);
  }
}

function buildGenerateRawConfig(settings, orderedPrompts) {
  const config = {
    ordered_prompts: orderedPrompts,
    should_stream: false,
    should_silence: true,
    generation_id: `mvu-secondary-${Date.now()}`,
  };
  if (settings.use_tavern_preset) {
    config.overrides = {
      chat_history: {
        with_depth_entries: false,
      },
    };
    if (!settings.include_world_info_before) {
      config.overrides.world_info_before = '';
    }
    if (!settings.include_world_info_after) {
      config.overrides.world_info_after = '';
    }
  }
  if (settings.use_custom_api) {
    config.custom_api = buildSecondaryParserCustomApi(settings);
  }
  return config;
}

async function runSecondaryVariableParse({ manual, reason }) {
  if (SECONDARY_PARSER_RUNTIME.running) {
    toastr.warning('二次变量解析正在运行，请稍候');
    return null;
  }

  const settings = saveSecondaryParserSettings(readPanelSettings());
  if (!manual && !settings.auto_run) {
    return null;
  }
  if (settings.use_custom_api && (!settings.apiurl || !settings.model)) {
    const message = '已启用自定义 API，但 API URL 或 Model 为空。';
    setSecondaryParserStatus(message);
    toastr.warning(message);
    return null;
  }

  const latestMessage = TavernHelper.getChatMessages('-1')?.[0];
  if (!latestMessage || latestMessage.role !== 'assistant') {
    const message = '当前没有可用于二次解析的最新助理楼层。';
    setSecondaryParserStatus(message);
    if (manual) {
      toastr.warning(message);
    }
    return null;
  }

  const targetReply = extractTargetReply(latestMessage.message);
  if (!targetReply) {
    const message = '最新助理楼层中没有可提取的正文内容。';
    setSecondaryParserStatus(message);
    if (manual) {
      toastr.warning(message);
    }
    return null;
  }

  const handledKey = `${latestMessage.message_id}:${hashText(targetReply)}`;
  if (!manual && handledKey === SECONDARY_PARSER_RUNTIME.last_handled_key) {
    setSecondaryParserStatus(`已跳过重复复核：message #${latestMessage.message_id}`);
    return null;
  }

  SECONDARY_PARSER_RUNTIME.running = true;
  setSecondaryParserStatus(`开始二次变量解析（${reason}）。`);

  try {
    const entries = await collectSecondaryPromptEntries(settings);
    if (entries.length === 0) {
      throw new Error('没有找到可注入的条目。请检查世界书标签或脚本设置。');
    }

    const chatVariables = getVariables({ type: 'chat' }) || {};
    const generatedText = await generateRaw(
      buildGenerateRawConfig(settings, buildPromptMessages(entries, settings, targetReply, chatVariables)),
    );
    SECONDARY_PARSER_RUNTIME.last_result_excerpt = truncateText(generatedText, 1200);
    refreshSecondaryParserPanel();

    const nextMessageData = await Mvu.parseMessage(generatedText, _.cloneDeep(latestMessage.data || {}));
    SECONDARY_PARSER_RUNTIME.self_applying = true;
    await TavernHelper.setChatMessage(
      {
        data: nextMessageData,
      },
      latestMessage.message_id,
      { refresh: 'all' },
    );

    SECONDARY_PARSER_RUNTIME.last_handled_key = handledKey;
    setSecondaryParserStatus(`二次变量解析完成，已回写到楼层 #${latestMessage.message_id}。`);
    toastr.success('二次变量解析完成');
    return generatedText;
  } catch (error) {
    const message = `二次变量解析失败：${String(error)}`;
    setSecondaryParserStatus(message);
    toastr.error(message);
    throw error;
  } finally {
    SECONDARY_PARSER_RUNTIME.running = false;
  }
}

function bindSecondaryParserButtons() {
  removeLegacySecondaryParserButtons();
  appendInexistentScriptButtons([
    { name: SECONDARY_PARSER_BUTTON_RUN, visible: true },
    { name: SECONDARY_PARSER_BUTTON_PREVIEW, visible: true },
  ]);
  removeLegacySecondaryParserButtons();
  [0, 300, 1000].forEach(delay => {
    setTimeout(() => {
      removeLegacySecondaryParserButtons();
    }, delay);
  });

  eventOn(getButtonEvent(SECONDARY_PARSER_BUTTON_RUN), () => {
    void runSecondaryVariableParse({ manual: true, reason: 'button' });
  });
  eventOn(getButtonEvent(SECONDARY_PARSER_BUTTON_PREVIEW), () => {
    void secondaryParserPreviewEntries();
  });
}

function removeLegacySecondaryParserButtons() {
  $('#script_buttons, #scriptButtons, body')
    .find('input.menu_button, button')
    .filter((_, element) => String(element.value || element.textContent || '').trim() === SECONDARY_PARSER_LEGACY_BUTTON_MODELS)
    .remove();
}

function bindSecondaryParserLifecycle() {
  eventOn(tavern_events.GENERATION_ENDED, () => {
    if (isSecondaryParserGenerationEventSuppressed()) {
      return;
    }
    const settings = loadSecondaryParserSettings();
    if (!settings.auto_run || SECONDARY_PARSER_RUNTIME.running) {
      return;
    }
    SECONDARY_PARSER_RUNTIME.awaiting_primary_update = true;
    SECONDARY_PARSER_RUNTIME.awaiting_primary_deadline = Date.now() + 60_000;
    setSecondaryParserStatus('正文请求结束，等待变量更新完成后自动执行二次解析。');
  });

  eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {
    if (SECONDARY_PARSER_RUNTIME.self_applying) {
      SECONDARY_PARSER_RUNTIME.self_applying = false;
      return;
    }
    if (!SECONDARY_PARSER_RUNTIME.awaiting_primary_update) {
      return;
    }
    if (Date.now() > SECONDARY_PARSER_RUNTIME.awaiting_primary_deadline) {
      SECONDARY_PARSER_RUNTIME.awaiting_primary_update = false;
      setSecondaryParserStatus('等待正文变量更新超时，已取消本次自动二次解析。');
      return;
    }
    SECONDARY_PARSER_RUNTIME.awaiting_primary_update = false;
    void runSecondaryVariableParse({ manual: false, reason: 'after_primary_update' });
  });
}

function exposeSecondaryParserDebugApi() {
  window.MvuSecondaryParser = {
    getSettings: () => _.cloneDeep(loadSecondaryParserSettings()),
    setSettings: patch => saveSecondaryParserSettings(patch),
    previewEntries: () => secondaryParserPreviewEntries(),
    loadModels: () => secondaryParserLoadModels(),
    testConnection: () => secondaryParserTestConnection(),
    runNow: () => runSecondaryVariableParse({ manual: true, reason: 'window_api' }),
    getRuntime: () => _.cloneDeep(SECONDARY_PARSER_RUNTIME),
  };
}

$(errorCatched(async () => {
  await waitGlobalInitialized('TavernHelper');
  await waitGlobalInitialized('Mvu');

  bindSecondaryParserButtons();
  bindSecondaryParserLifecycle();
  exposeSecondaryParserDebugApi();

  $(() => {
    mountSecondaryParserPanel();
    $(window).on('pagehide', () => {
      $(document).off('mousedown.mvuSecondaryParserModelPicker');
      $(`#${SECONDARY_PARSER_PANEL_ID}`).remove();
    });
  });
}));
