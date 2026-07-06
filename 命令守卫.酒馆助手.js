const ENV_CONFLICT_FIELD = '待处理的坐标冲突';
const LEGACY_ENV_PENDING_FIELD = '待更新';
const AUTO_PLACEHOLDER_NAME = '待生成';

function stripQuotes(text) {
    const trimmed = text.trim();
    if ((trimmed.startsWith("'") && trimmed.endsWith("'")) ||
        (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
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
    const plain = stripQuotes(String(rawPath ?? '').trim());
    return plain.startsWith('/') ? 'json-pointer' : 'dot';
}
function parsePathSegments(rawPath) {
    const plain = stripQuotes(String(rawPath ?? '').trim());
    if (!plain) {
        return [];
    }
    const segments = plain.startsWith('/')
        ? plain
            .split('/')
            .slice(1)
            .map(decodeJsonPointerPart)
        : plain.split('.');
    const compact = segments.map(segment => segment.trim()).filter(Boolean);
    if (compact[0] === 'stat_data') {
        return compact.slice(1);
    }
    return compact;
}
function parseInsertKey(rawKey) {
    const plain = stripQuotes(String(rawKey ?? '').trim());
    if (!plain || plain === '-') {
        return null;
    }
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
function isEnvironmentPath(segments) {
    return segments[0] === '环境';
}
function isEnvironmentMetaPath(segments) {
    return segments[4] === ENV_CONFLICT_FIELD || segments[4] === LEGACY_ENV_PENDING_FIELD;
}
function tryParseLiteral(valueLiteral) {
    const trimmed = String(valueLiteral ?? '').trim();
    if (!trimmed) {
        return undefined;
    }
    try {
        return JSON.parse(trimmed);
    }
    catch {
        const plain = stripQuotes(trimmed);
        if (plain !== trimmed) {
            return plain;
        }
        return undefined;
    }
}
function isPlainRecord(value) {
    return Object.prototype.toString.call(value) === '[object Object]';
}
function ensureObjectPath(rewritten, statDataShadow, ensuredParentPath, segments, pathStyle, reason) {
    const parentPath = toDotPath(segments);
    if (ensuredParentPath.has(parentPath)) {
        return;
    }
    if (_.has(statDataShadow, parentPath)) {
        ensuredParentPath.add(parentPath);
        return;
    }
    rewritten.push(makeSetCommand(toCommandPath(segments, pathStyle), '{}', reason));
    _.set(statDataShadow, parentPath, {});
    ensuredParentPath.add(parentPath);
}
function pushSetCommand(rewritten, statDataShadow, segments, pathStyle, valueLiteral, parsedValue, reason) {
    rewritten.push(makeSetCommand(toCommandPath(segments, pathStyle), valueLiteral, reason));
    _.set(statDataShadow, toDotPath(segments), parsedValue === undefined ? {} : parsedValue);
}
function pushInsertCommand(rewritten, statDataShadow, segments, pathStyle, valueLiteral, parsedValue, reason) {
    rewritten.push(makeInsertCommand(toCommandPath(segments, pathStyle), valueLiteral, reason));
    _.set(statDataShadow, toDotPath(segments), parsedValue === undefined ? {} : parsedValue);
}
function collectEnvironmentLeafInsertTargets(baseSegments, value) {
    const targets = [];
    const walk = (segments, node) => {
        if (segments.length === 4) {
            if (isPlainRecord(node)) {
                targets.push({
                    segments,
                    value: _.cloneDeep(node),
                });
            }
            return;
        }
        if (!isPlainRecord(node)) {
            return;
        }
        Object.entries(node).forEach(([key, child]) => {
            walk(segments.concat(String(key)), child);
        });
    };
    walk(baseSegments, value);
    return targets;
}
function expandEnvironmentObjectCommand(rewritten, statDataShadow, ensuredParentPath, baseSegments, pathStyle, value, reason) {
    if (!isPlainRecord(value)) {
        pushSetCommand(rewritten, statDataShadow, baseSegments, pathStyle, JSON.stringify(value), value, reason);
        return;
    }
    ensureObjectPath(rewritten, statDataShadow, ensuredParentPath, baseSegments, pathStyle, baseSegments.length >= 4
        ? '[命令守卫] 补齐环境坐标叶子对象，避免后续字段写入失败'
        : '[命令守卫] 补齐环境父级对象，避免递归写入失效');
    const entries = Object.entries(value);
    if (entries.length === 0) {
        return;
    }
    for (const [key, childValue] of entries) {
        const childSegments = baseSegments.concat(key);
        if (isPlainRecord(childValue)) {
            expandEnvironmentObjectCommand(rewritten, statDataShadow, ensuredParentPath, childSegments, pathStyle, childValue, reason);
            continue;
        }
        pushSetCommand(rewritten, statDataShadow, childSegments, pathStyle, JSON.stringify(childValue), childValue, reason);
    }
}
function collectEnvironmentVisibleWindows(statDataShadow) {
    const viewRoot = _.get(statDataShadow, '视角', {}) || {};
    const viewNames = Object.keys(viewRoot).filter(name => {
        const view = viewRoot[name];
        return (view &&
            typeof view === 'object' &&
            !Array.isArray(view) &&
            Number.isFinite(Number(view.x)) &&
            Number.isFinite(Number(view.y)) &&
            view.z !== undefined &&
            view.z !== null);
    });
    const windows = [];
    for (const viewName of viewNames) {
        const viewData = viewRoot[viewName] || {};
        const envX = Number(viewData.x);
        const envY = Number(viewData.y);
        const envZ = Math.floor(Number(viewData.z) / 10) * 10;
        for (let n = 0; n <= 9; n += 1) {
            const z = envZ + n;
            const radius = Math.max(1, 10 - n * 2);
            const baseY = Math.floor(envY / (10 ** n));
            const baseX = Math.floor(envX / (10 ** n));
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
function getEnvironmentLeafSegments(segments) {
    if (segments.length < 4) {
        return null;
    }
    return segments.slice(0, 4);
}
function isEnvironmentLeafVisible(leafSegments, visibleWindows) {
    if (visibleWindows.length === 0) {
        return true;
    }
    const z = Number(leafSegments[1]);
    const y = Number(leafSegments[2]);
    const x = Number(leafSegments[3]);
    if (!Number.isFinite(z) || !Number.isFinite(y) || !Number.isFinite(x)) {
        return true;
    }
    return visibleWindows.some(window => window.z === z &&
        x >= window.xMin &&
        x <= window.xMax &&
        y >= window.yMin &&
        y <= window.yMax);
}
function buildConflictCandidate(fullSegments, parsedValue, statDataShadow) {
    if (fullSegments.length === 4) {
        return isPlainRecord(parsedValue) ? _.cloneDeep(parsedValue) : null;
    }
    const leafSegments = getEnvironmentLeafSegments(fullSegments);
    if (!leafSegments) {
        return null;
    }
    const leafPath = toDotPath(leafSegments);
    const nextLeafValue = _.cloneDeep(_.get(statDataShadow, leafPath));
    if (!isPlainRecord(nextLeafValue)) {
        return null;
    }
    const relativePath = toDotPath(fullSegments.slice(4));
    _.set(nextLeafValue, relativePath, parsedValue === undefined ? {} : parsedValue);
    return nextLeafValue;
}
function buildConflictEntry(candidate, leafSegments) {
    const z = leafSegments[1];
    const y = leafSegments[2];
    const x = leafSegments[3];
    const fallbackName = `坐标冲突 ${z}/${y}/${x}`;
    const fallbackDescription = `不可见环境坐标 ${z}/${y}/${x} 的写入与现有坐标冲突。`;
    const rawName = String(candidate.名字 ?? '').trim();
    const rawDescription = String(candidate.描述 ?? '').trim();
    const rawSvg = String(candidate.svg ?? '').trim();
    return {
        名字: rawName || fallbackName,
        描述: rawDescription || fallbackDescription,
        svg: rawSvg || '<svg></svg>',
    };
}
function buildConflictId(statDataShadow, leafSegments) {
    const collectionPath = `${toDotPath(leafSegments)}.${ENV_CONFLICT_FIELD}`;
    const collection = _.get(statDataShadow, collectionPath, {});
    const usedIds = isPlainRecord(collection) ? new Set(Object.keys(collection)) : new Set();
    let index = usedIds.size + 1;
    while (usedIds.has(`conflict_${index}`)) {
        index += 1;
    }
    return `conflict_${index}`;
}
function rerouteEnvironmentConflict(rewritten, statDataShadow, ensuredParentPath, leafSegments, pathStyle, conflictEntry) {
    const collectionSegments = leafSegments.concat(ENV_CONFLICT_FIELD);
    ensureObjectPath(rewritten, statDataShadow, ensuredParentPath, collectionSegments, pathStyle, '[命令守卫] 补齐坐标冲突缓存，避免冲突记录写入失败');
    const conflictId = buildConflictId(statDataShadow, leafSegments);
    pushSetCommand(rewritten, statDataShadow, collectionSegments.concat(conflictId), pathStyle, JSON.stringify(conflictEntry), conflictEntry, '[命令守卫] 不可见环境坐标发生写入冲突，改写为坐标冲突缓存');
}
function getZGroupBase(z) {
    return Math.floor(Number(z) / 10) * 10;
}
function getScaleLevel(z) {
    return Number(z) - getZGroupBase(z);
}
function getViewEntries(statDataShadow) {
    const viewRoot = _.get(statDataShadow, '视角', {}) || {};
    return Object.entries(viewRoot).filter(([, viewData]) => isPlainRecord(viewData) &&
        Number.isFinite(Number(viewData.x)) &&
        Number.isFinite(Number(viewData.y)) &&
        Number.isFinite(Number(viewData.z)));
}
function getEnvironmentZListByBase(statDataShadow, baseZ) {
    const environmentRoot = _.get(statDataShadow, '环境', {}) || {};
    return Object.keys(environmentRoot)
        .map(z => Number(z))
        .filter(z => Number.isFinite(z) && getZGroupBase(z) === Number(baseZ))
        .map(z => Math.trunc(z))
        .sort((a, b) => a - b);
}
function countEnvironmentLeafCountByZ(statDataShadow, z) {
    const zRoot = _.get(statDataShadow, ['环境', String(z)], {});
    if (!isPlainRecord(zRoot)) {
        return 0;
    }
    let count = 0;
    Object.values(zRoot).forEach(yGroup => {
        if (!isPlainRecord(yGroup)) {
            return;
        }
        Object.values(yGroup).forEach(xLeaf => {
            if (isPlainRecord(xLeaf)) {
                count += 1;
            }
        });
    });
    return count;
}
function buildAutoPlaceholderLeaf() {
    return {
        名字: AUTO_PLACEHOLDER_NAME,
        描述: '',
        svg: '',
        [ENV_CONFLICT_FIELD]: {},
    };
}
function buildViewLeafSegments(viewData, targetZ) {
    const scaleLevel = Math.max(0, getScaleLevel(targetZ));
    const divisor = 10 ** scaleLevel;
    const y = Math.floor(Number(viewData.y) / divisor);
    const x = Math.floor(Number(viewData.x) / divisor);
    return ['环境', String(targetZ), String(y), String(x)];
}
function ensureEnvironmentLeafPlaceholder(rewritten, statDataShadow, ensuredParentPath, leafSegments, reason) {
    const leafPath = toDotPath(leafSegments);
    if (_.has(statDataShadow, leafPath)) {
        return false;
    }
    for (let i = 1; i < leafSegments.length; i += 1) {
        ensureObjectPath(rewritten, statDataShadow, ensuredParentPath, leafSegments.slice(0, i), 'dot', '[命令守卫] 补齐环境父级路径，避免待生成占位写入失败');
    }
    const placeholder = buildAutoPlaceholderLeaf();
    pushSetCommand(rewritten, statDataShadow, leafSegments, 'dot', JSON.stringify(placeholder), placeholder, reason);
    return true;
}
function ensureViewScalePlaceholders(rewritten, statDataShadow, ensuredParentPath) {
    const generated = {
        existingScale: 0,
        expandedScale: 0,
    };
    const viewEntries = getViewEntries(statDataShadow);
    for (const [viewName, viewData] of viewEntries) {
        const baseZ = getZGroupBase(viewData.z);
        const zList = getEnvironmentZListByBase(statDataShadow, baseZ);
        if (zList.length === 0) {
            continue;
        }
        zList.forEach(targetZ => {
            const created = ensureEnvironmentLeafPlaceholder(rewritten, statDataShadow, ensuredParentPath, buildViewLeafSegments(viewData, targetZ), `[命令守卫] 视角“${viewName}”缺少同基准远近层级坐标，自动补齐“待生成”占位`);
            if (created) {
                generated.existingScale += 1;
            }
        });
        const highestZ = zList[zList.length - 1];
        const highestScaleLeafCount = countEnvironmentLeafCountByZ(statDataShadow, highestZ);
        const nextScaleLevel = getScaleLevel(highestZ) + 1;
        if (highestScaleLeafCount <= 1 || nextScaleLevel > 9) {
            continue;
        }
        const nextZ = Number(baseZ) + nextScaleLevel;
        const created = ensureEnvironmentLeafPlaceholder(rewritten, statDataShadow, ensuredParentPath, buildViewLeafSegments(viewData, nextZ), `[命令守卫] 视角“${viewName}”所在基准的最高远近层级坐标数大于 1，自动预留更高一层“待生成”占位`);
        if (created) {
            generated.expandedScale += 1;
        }
    }
    return generated;
}
$(errorCatched(async () => {
    await waitGlobalInitialized('Mvu');
    eventOn(Mvu.events.COMMAND_PARSED, (variables, commands) => {
        const statDataShadow = _.cloneDeep(_.get(variables, 'stat_data', {}));
        const rewritten = [];
        const ensuredParentPath = new Set();
        let blockedCount = 0;
        let reroutedConflictCount = 0;
        for (const command of commands) {
            if (command.type !== 'insert' && command.type !== 'set') {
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
            }
            else if (command.args.length === 2) {
                pathStyle = detectPathStyle(command.args[0]);
                fullSegments = parsePathSegments(command.args[0]);
                valueLiteral = command.args[1];
            }
            else {
                pathStyle = detectPathStyle(command.args[0]);
                const parentSegments = parsePathSegments(command.args[0]);
                const key = parseInsertKey(command.args[1]);
                if (key === null) {
                    if (isEnvironmentPath(parentSegments)) {
                        blockedCount += 1;
                        continue;
                    }
                    rewritten.push(command);
                    continue;
                }
                fullSegments = parentSegments.concat(key);
                valueLiteral = command.args[2];
            }
            if (!isEnvironmentPath(fullSegments)) {
                rewritten.push(command);
                continue;
            }
            if (isEnvironmentMetaPath(fullSegments)) {
                blockedCount += 1;
                continue;
            }
            const parsedValue = tryParseLiteral(valueLiteral);
            if (isPlainRecord(parsedValue) && fullSegments.length < 4) {
                const leafTargets = collectEnvironmentLeafInsertTargets(fullSegments, parsedValue);
                if (leafTargets.length === 0) {
                    blockedCount += 1;
                    continue;
                }
                const visibleWindows = collectEnvironmentVisibleWindows(statDataShadow);
                for (const { segments: leafTargetSegments, value: leafTargetValue } of leafTargets) {
                    const leafTargetPath = toDotPath(leafTargetSegments);
                    const leafTargetExists = _.has(statDataShadow, leafTargetPath);
                    if (leafTargetExists && !isEnvironmentLeafVisible(leafTargetSegments, visibleWindows)) {
                        const conflictCandidate = buildConflictCandidate(leafTargetSegments, leafTargetValue, statDataShadow);
                        if (conflictCandidate) {
                            rerouteEnvironmentConflict(rewritten, statDataShadow, ensuredParentPath, leafTargetSegments, pathStyle, buildConflictEntry(conflictCandidate, leafTargetSegments));
                            reroutedConflictCount += 1;
                            continue;
                        }
                    }
                    for (let i = 1; i < leafTargetSegments.length; i += 1) {
                        ensureObjectPath(rewritten, statDataShadow, ensuredParentPath, leafTargetSegments.slice(0, i), pathStyle, '[命令守卫] 补齐环境父级路径，避免父级对象拆分后写入失败');
                    }
                    pushInsertCommand(rewritten, statDataShadow, leafTargetSegments, pathStyle, JSON.stringify(leafTargetValue), leafTargetValue, '[命令守卫] 环境父级对象写入拆分为 x 级 insert，避免清空未提及子叶');
                }
                continue;
            }
            const leafSegments = getEnvironmentLeafSegments(fullSegments);
            const leafPath = leafSegments ? toDotPath(leafSegments) : '';
            const leafExists = leafSegments ? _.has(statDataShadow, leafPath) : false;
            const visibleWindows = collectEnvironmentVisibleWindows(statDataShadow);
            if (command.type === 'insert' &&
                leafSegments &&
                leafExists &&
                !isEnvironmentLeafVisible(leafSegments, visibleWindows)) {
                const conflictCandidate = buildConflictCandidate(fullSegments, parsedValue, statDataShadow);
                if (conflictCandidate) {
                    rerouteEnvironmentConflict(rewritten, statDataShadow, ensuredParentPath, leafSegments, pathStyle, buildConflictEntry(conflictCandidate, leafSegments));
                    reroutedConflictCount += 1;
                    continue;
                }
            }
            if (isPlainRecord(parsedValue)) {
                expandEnvironmentObjectCommand(rewritten, statDataShadow, ensuredParentPath, fullSegments, pathStyle, parsedValue, command.type === 'insert'
                    ? fullSegments.length >= 4
                        ? '[命令守卫] 环境整格 insert 拆分为字段级 set，避免覆盖未提及子级'
                        : '[命令守卫] 环境父级 insert 拆分为递归 set，避免覆盖已有子级'
                    : fullSegments.length >= 4
                        ? '[命令守卫] 环境整格 set 拆分为字段级 set，避免覆盖未提及子级'
                        : '[命令守卫] 环境父级 set 拆分为递归 set，避免覆盖已有子级');
                continue;
            }
            if (fullSegments.length === 4) {
                blockedCount += 1;
                continue;
            }
            if (fullSegments.length < 4) {
                blockedCount += 1;
                continue;
            }
            if (command.type === 'insert') {
                for (let i = 1; i < fullSegments.length; i += 1) {
                    const parentSegments = fullSegments.slice(0, i);
                    const parentPath = toDotPath(parentSegments);
                    if (ensuredParentPath.has(parentPath)) {
                        continue;
                    }
                    if (_.has(statDataShadow, parentPath)) {
                        ensuredParentPath.add(parentPath);
                        continue;
                    }
                    rewritten.push(makeSetCommand(toCommandPath(parentSegments, pathStyle), '{}', '[命令守卫] 补齐环境父级路径，避免 insert 因父级缺失失效'));
                    _.set(statDataShadow, parentPath, {});
                    ensuredParentPath.add(parentPath);
                }
                pushSetCommand(rewritten, statDataShadow, fullSegments, pathStyle, valueLiteral, parsedValue, '[命令守卫] 环境 insert 改写为 set，避免父级缺失导致失效');
                continue;
            }
            rewritten.push(command);
            _.set(statDataShadow, toDotPath(fullSegments), parsedValue === undefined ? {} : parsedValue);
        }
        const autoPlaceholderCounts = ensureViewScalePlaceholders(rewritten, statDataShadow, ensuredParentPath);
        commands.splice(0, commands.length, ...rewritten);
        if (blockedCount > 0) {
            toastr.warning(`[命令守卫] 已拦截 ${blockedCount} 条环境写入：缓存字段与非法父级路径不允许直接改写。`);
        }
        if (reroutedConflictCount > 0) {
            toastr.warning(`[命令守卫] 已改写 ${reroutedConflictCount} 条不可见环境冲突写入到“${ENV_CONFLICT_FIELD}”。`);
        }
        if (autoPlaceholderCounts.existingScale > 0 || autoPlaceholderCounts.expandedScale > 0) {
            toastr.info(`[命令守卫] 已补齐 ${autoPlaceholderCounts.existingScale} 个同基准远近层级“待生成”坐标，并新增 ${autoPlaceholderCounts.expandedScale} 个更高远近层级占位。`);
        }
    });
}));
