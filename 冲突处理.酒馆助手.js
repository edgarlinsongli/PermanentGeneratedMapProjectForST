await waitGlobalInitialized('Mvu');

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

function pushSetCommand(rewritten, statDataShadow, segments, pathStyle, valueLiteral, parsedValue, reason) {
  rewritten.push(makeSetCommand(toCommandPath(segments, pathStyle), valueLiteral, reason));
  _.set(statDataShadow, toDotPath(segments), parsedValue === undefined ? {} : _.cloneDeep(parsedValue));
}

function getEnvironmentLeafSegments(segments) {
  if (segments.length < 4) return null;
  return segments.slice(0, 4);
}

function collectEnvironmentVisibleWindows(statDataShadow) {
  const viewRoot = _.get(statDataShadow, '视角', {}) || {};
  const viewNames = Object.keys(viewRoot).filter(name => {
    const view = viewRoot[name];
    return (
      view &&
      typeof view === 'object' &&
      !Array.isArray(view) &&
      Number.isFinite(Number(view.x)) &&
      Number.isFinite(Number(view.y)) &&
      view.z !== undefined &&
      view.z !== null
    );
  });

  const windows = [];
  for (const viewName of viewNames) {
    const viewData = viewRoot[viewName] || {};
    const envX = Number(viewData.x);
    const envY = Number(viewData.y);
    const envZBase = Math.floor(Number(viewData.z) / 10) * 10;

    for (let n = 0; n <= 9; n += 1) {
      const z = envZBase + n;
      const radius = Math.max(1, 10 - n * 2);

      const baseY = Math.floor(envY / 10 ** n);
      const baseX = Math.floor(envX / 10 ** n);

      windows.push({
        z,
        xMin: Math.trunc(baseX) - radius,
        xMax: Math.trunc(baseX) + radius,
        yMin: Math.trunc(baseY) - radius,
        yMax: Math.trunc(baseY) + radius,
      });
    }
  }

  return windows;
}

function isEnvironmentLeafVisible(leafSegments, visibleWindows) {
  if (!leafSegments) return true;
  if (visibleWindows.length === 0) return true;

  const z = Number(leafSegments[1]);
  const y = Number(leafSegments[2]);
  const x = Number(leafSegments[3]);

  if (!Number.isFinite(z) || !Number.isFinite(y) || !Number.isFinite(x)) {
    return true;
  }

  return visibleWindows.some(
    window => window.z === z && x >= window.xMin && x <= window.xMax && y >= window.yMin && y <= window.yMax,
  );
}

function buildConflictCandidate(fullSegments, parsedValue, statDataShadow) {
  if (fullSegments.length === 4) {
    return isPlainRecord(parsedValue) ? _.cloneDeep(parsedValue) : null;
  }

  const leafSegments = getEnvironmentLeafSegments(fullSegments);
  if (!leafSegments) return null;

  const leafPath = toDotPath(leafSegments);
  const nextLeafValue = _.cloneDeep(_.get(statDataShadow, leafPath));

  if (!isPlainRecord(nextLeafValue)) return null;

  const relativePath = toDotPath(fullSegments.slice(4));
  _.set(nextLeafValue, relativePath, parsedValue === undefined ? {} : _.cloneDeep(parsedValue));
  return nextLeafValue;
}

function buildConflictEntry(candidate, leafSegments) {
  const z = leafSegments[1];
  const y = leafSegments[2];
  const x = leafSegments[3];

  const rawName = String(candidate?.名字 ?? '').trim();
  const rawDescription = String(candidate?.描述 ?? '').trim();
  const rawSvg = String(candidate?.svg ?? '').trim();

  return {
    名字: rawName || `坐标冲突 ${z}/${y}/${x}`,
    描述: rawDescription || `不可见环境坐标 ${z}/${y}/${x} 的写入与现有坐标冲突。`,
    svg: rawSvg || '<svg></svg>',
  };
}

function buildConflictId(statDataShadow, leafSegments) {
  const path = `${toDotPath(leafSegments)}.${ENV_CONFLICT_FIELD}`;
  const collection = _.get(statDataShadow, path, {});
  const usedIds = isPlainRecord(collection) ? new Set(Object.keys(collection)) : new Set();

  let index = usedIds.size + 1;
  while (usedIds.has(`conflict_${index}`)) {
    index += 1;
  }
  return `conflict_${index}`;
}

function rerouteEnvironmentConflict(
  rewritten,
  statDataShadow,
  ensuredParentPath,
  leafSegments,
  pathStyle,
  conflictEntry,
) {
  const collectionSegments = leafSegments.concat(ENV_CONFLICT_FIELD);

  for (let i = 1; i <= collectionSegments.length - 1; i += 1) {
    ensureObjectPath(
      rewritten,
      statDataShadow,
      ensuredParentPath,
      collectionSegments.slice(0, i),
      pathStyle,
      '[命令守卫-3] 补齐严格父级，准备写入“待处理的坐标冲突”',
    );
  }

  const conflictId = buildConflictId(statDataShadow, leafSegments);

  pushSetCommand(
    rewritten,
    statDataShadow,
    collectionSegments.concat(conflictId),
    pathStyle,
    JSON.stringify(conflictEntry),
    conflictEntry,
    '[命令守卫-3] 不可见环境 insert 发生坐标冲突，已转存到“待处理的坐标冲突”',
  );
}

$(
  errorCatched(async () => {
    eventOn(Mvu.events.COMMAND_PARSED, (variables, commands) => {
      const statDataShadow = _.cloneDeep(_.get(variables, 'stat_data', {}));
      const rewritten = [];
      const ensuredParentPath = new Set();

      let reroutedConflictCount = 0;

      for (const command of commands) {
        if (command.type !== 'insert' && command.type !== 'set' && command.type !== 'remove') {
          rewritten.push(command);
          continue;
        }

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

        const parsedValue = tryParseLiteral(valueLiteral);
        const leafSegments = getEnvironmentLeafSegments(fullSegments);
        const visibleWindows = collectEnvironmentVisibleWindows(statDataShadow);
        const leafPath = leafSegments ? toDotPath(leafSegments) : '';
        const leafExists = leafSegments ? _.has(statDataShadow, leafPath) : false;

        if (
          command.type === 'insert' &&
          leafSegments &&
          leafExists &&
          !isEnvironmentLeafVisible(leafSegments, visibleWindows)
        ) {
          const conflictCandidate = buildConflictCandidate(fullSegments, parsedValue, statDataShadow);
          if (conflictCandidate) {
            rerouteEnvironmentConflict(
              rewritten,
              statDataShadow,
              ensuredParentPath,
              leafSegments,
              pathStyle,
              buildConflictEntry(conflictCandidate, leafSegments),
            );
            reroutedConflictCount += 1;
            continue;
          }
        }

        rewritten.push(command);

        _.set(statDataShadow, toDotPath(fullSegments), parsedValue === undefined ? {} : _.cloneDeep(parsedValue));
      }

      commands.splice(0, commands.length, ...rewritten);

      if (reroutedConflictCount > 0) {
        toastr.warning(`[命令守卫-3] 已改写 ${reroutedConflictCount} 条不可见环境冲突写入到“${ENV_CONFLICT_FIELD}”。`);
      }
    });
  }),
);
