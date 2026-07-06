const ENV_CONFLICT_FIELD = '待处理的坐标冲突';

function stripQuotes(text) {
  const trimmed = String(text ?? '').trim();
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function decodeJsonPointerPart(part) {
  return part.replaceAll('~1', '/').replaceAll('~0', '~');
}

function encodeJsonPointerPart(part) {
  return part.replaceAll('~', '~0').replaceAll('/', '~1');
}

function detectPathStyle(rawPath) {
  const plain = stripQuotes(rawPath);
  return plain.startsWith('/') ? 'json-pointer' : 'dot';
}

function parsePathSegments(rawPath) {
  const plain = stripQuotes(rawPath);
  if (!plain) return [];

  const segments = plain.startsWith('/') ? plain.split('/').slice(1).map(decodeJsonPointerPart) : plain.split('.');

  const compact = segments.map(v => String(v).trim()).filter(Boolean);
  if (compact[0] === 'stat_data') return compact.slice(1);
  return compact;
}

function parseInsertKey(rawKey) {
  const plain = stripQuotes(rawKey);
  if (!plain || plain === '-') return null;
  return plain;
}

function toDotPath(segments) {
  return segments.join('.');
}

function toCommandPath(segments, style) {
  if (style === 'json-pointer') {
    return `/${segments.map(encodeJsonPointerPart).join('/')}`;
  }
  return toDotPath(segments);
}

function makeSetCommand(path, valueLiteral, reason) {
  return {
    type: 'set',
    full_match: `_.set('${path}', ${valueLiteral})`,
    args: [path, valueLiteral],
    reason,
  };
}

function makeInsertCommand(path, valueLiteral, reason) {
  return {
    type: 'insert',
    full_match: `_.insert('${path}', ${valueLiteral})`,
    args: [path, valueLiteral],
    reason,
  };
}

function tryParseLiteral(valueLiteral) {
  const trimmed = String(valueLiteral ?? '').trim();
  if (!trimmed) return undefined;

  try {
    return JSON.parse(trimmed);
  } catch {
    const plain = stripQuotes(trimmed);
    if (plain !== trimmed) return plain;
    return undefined;
  }
}

function isPlainRecord(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function isEnvironmentPath(segments) {
  return segments[0] === '环境';
}

function isEnvironmentMetaPath(segments) {
  return segments[4] === ENV_CONFLICT_FIELD;
}

/**
 * 只补严格祖先节点。
 * 例如 /环境/0/100/100 只会检查并补：
 * /环境
 * /环境/0
 * /环境/0/100
 * 不会补任何兄弟、区间或范围节点。
 */
function ensureObjectPath(rewritten, statDataShadow, ensuredParentPath, segments, pathStyle, reason) {
  const dotPath = toDotPath(segments);
  if (!dotPath) return;

  if (ensuredParentPath.has(dotPath)) return;

  if (_.has(statDataShadow, dotPath)) {
    ensuredParentPath.add(dotPath);
    return;
  }

  rewritten.push(makeSetCommand(toCommandPath(segments, pathStyle), '{}', reason));
  _.set(statDataShadow, dotPath, {});
  ensuredParentPath.add(dotPath);
}

function pushShadowValue(statDataShadow, segments, parsedValue) {
  _.set(statDataShadow, toDotPath(segments), parsedValue === undefined ? {} : _.cloneDeep(parsedValue));
}

/**
 * 仅当 path 写到父级（<4）且 value 是对象时，
 * 才把 value 拆成多个“完整到 x 的 insert”。
 * 只拆到 x，不再递归拆到字段级。
 */
function collectEnvironmentLeafTargets(baseSegments, value) {
  const targets = [];

  const walk = (segments, node) => {
    if (segments.length === 4) {
      if (isPlainRecord(node)) {
        targets.push({
          segments: _.cloneDeep(segments),
          value: _.cloneDeep(node),
        });
      }
      return;
    }

    if (!isPlainRecord(node)) return;

    Object.entries(node).forEach(([key, child]) => {
      walk(segments.concat(String(key)), child);
    });
  };

  walk(baseSegments, value);
  return targets;
}

$(
  errorCatched(async () => {
    await waitGlobalInitialized('Mvu');

    eventOn(Mvu.events.COMMAND_PARSED, (variables, commands) => {
      const statDataShadow = _.cloneDeep(_.get(variables, 'stat_data', {}));
      const rewritten = [];
      const ensuredParentPath = new Set();

      let ensureCount = 0;
      let splitCount = 0;
      let blockedCount = 0;

      for (const command of commands) {
        if (command.type !== 'insert' && command.type !== 'set' && command.type !== 'remove') {
          rewritten.push(command);
          continue;
        }

        // remove：允许对 x 或 x 子叶删除，这里只透传
        if (command.type === 'remove') {
          rewritten.push(command);
          continue;
        }

        let fullSegments = [];
        let valueLiteral = '';
        let pathStyle = 'dot';

        if (command.type === 'set') {
          if (command.args.length < 2) {
            rewritten.push(command);
            continue;
          }
          pathStyle = detectPathStyle(command.args[0]);
          fullSegments = parsePathSegments(command.args[0]);
          valueLiteral = command.args[1];
        } else {
          if (command.args.length === 2) {
            pathStyle = detectPathStyle(command.args[0]);
            fullSegments = parsePathSegments(command.args[0]);
            valueLiteral = command.args[1];
          } else {
            pathStyle = detectPathStyle(command.args[0]);
            const parentSegments = parsePathSegments(command.args[0]);
            const key = parseInsertKey(command.args[1]);

            if (key === null) {
              rewritten.push(command);
              continue;
            }

            fullSegments = parentSegments.concat(key);
            valueLiteral = command.args[2];
          }
        }

        if (!isEnvironmentPath(fullSegments)) {
          rewritten.push(command);
          continue;
        }

        // 保护冲突容器本身，避免脚本1误改
        if (isEnvironmentMetaPath(fullSegments)) {
          blockedCount += 1;
          continue;
        }

        const parsedValue = tryParseLiteral(valueLiteral);

        // 规则 2：path 只到父级，且 value 是对象 => 拆成多个完整 x 路径 insert
        if (fullSegments.length < 4 && isPlainRecord(parsedValue)) {
          const leafTargets = collectEnvironmentLeafTargets(fullSegments, parsedValue);

          if (leafTargets.length === 0) {
            blockedCount += 1;
            continue;
          }

          for (const { segments: leafSegments, value: leafValue } of leafTargets) {
            // 只补严格祖先：环境 / z / y
            for (let i = 1; i < leafSegments.length; i += 1) {
              const beforeSize = ensuredParentPath.size;
              ensureObjectPath(
                rewritten,
                statDataShadow,
                ensuredParentPath,
                leafSegments.slice(0, i),
                pathStyle,
                '[命令守卫-1] 补齐严格父级，确保 x 级拆分写入可落点',
              );
              if (ensuredParentPath.size > beforeSize) {
                ensureCount += 1;
              }
            }

            rewritten.push(
              makeInsertCommand(
                toCommandPath(leafSegments, pathStyle),
                JSON.stringify(leafValue),
                '[命令守卫-1] 环境父级写入已拆成 x 级 insert，保护未提及子叶',
              ),
            );
            pushShadowValue(statDataShadow, leafSegments, leafValue);
            splitCount += 1;
          }

          continue;
        }

        // path 已到 x 或 x 子叶：只补严格祖先，然后保留原写入
        for (let i = 1; i < fullSegments.length; i += 1) {
          const beforeSize = ensuredParentPath.size;
          ensureObjectPath(
            rewritten,
            statDataShadow,
            ensuredParentPath,
            fullSegments.slice(0, i),
            pathStyle,
            '[命令守卫-1] 补齐严格父级，避免因父级不存在导致写入失败',
          );
          if (ensuredParentPath.size > beforeSize) {
            ensureCount += 1;
          }
        }

        // 不再拦截 x 级写入；也不再递归拆 value 到字段级
        rewritten.push(command);
        pushShadowValue(statDataShadow, fullSegments, parsedValue);
      }

      commands.splice(0, commands.length, ...rewritten);

      if (splitCount > 0) {
        toastr.info(`[命令守卫-1] 已将 ${splitCount} 条环境父级写入拆为 x 级 insert。`);
      }
      if (ensureCount > 0) {
        toastr.info(`[命令守卫-1] 已补齐严格父级 ${ensureCount} 次。`);
      }
      if (blockedCount > 0) {
        toastr.warning(`[命令守卫-1] 已拦截 ${blockedCount} 条对“${ENV_CONFLICT_FIELD}”的直接写入。`);
      }
    });
  }),
);
