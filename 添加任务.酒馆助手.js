await waitGlobalInitialized('Mvu');

const AUTO_PLACEHOLDER_NAME = '？|待生成';

function isPlainRecord(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function isValidView(viewData) {
  return (
    isPlainRecord(viewData) &&
    Number.isFinite(Number(viewData.x)) &&
    Number.isFinite(Number(viewData.y)) &&
    Number.isFinite(Number(viewData.z))
  );
}

function getZGroupBase(z) {
  return Math.floor(Number(z) / 10) * 10;
}

function getScaleLevel(z) {
  return Number(z) - getZGroupBase(z);
}

function getChangedViewNames(newVariables, oldVariables) {
  const newViewRoot = _.get(newVariables, 'stat_data.视角', {}) || {};
  const oldViewRoot = _.get(oldVariables, 'stat_data.视角', {}) || {};

  const allNames = _.uniq([...Object.keys(newViewRoot), ...Object.keys(oldViewRoot)]);

  return allNames.filter(name => {
    const newView = newViewRoot[name];
    const oldView = oldViewRoot[name];

    return (
      _.get(newView, 'x') !== _.get(oldView, 'x') ||
      _.get(newView, 'y') !== _.get(oldView, 'y') ||
      _.get(newView, 'z') !== _.get(oldView, 'z')
    );
  });
}

function getEnvironmentZListByBase(statData, baseZ) {
  const environmentRoot = _.get(statData, '环境', {}) || {};

  return Object.keys(environmentRoot)
    .map(z => Number(z))
    .filter(z => Number.isFinite(z) && getZGroupBase(z) === Number(baseZ))
    .map(z => Math.trunc(z))
    .sort((a, b) => a - b);
}

function countEnvironmentLeafCountByZ(statData, z) {
  const zRoot = _.get(statData, ['环境', String(z)], {});
  if (!isPlainRecord(zRoot)) return 0;

  let count = 0;

  Object.values(zRoot).forEach(yGroup => {
    if (!isPlainRecord(yGroup)) return;

    Object.values(yGroup).forEach(xLeaf => {
      if (isPlainRecord(xLeaf)) count += 1;
    });
  });

  return count;
}

function buildAutoPlaceholderLeaf() {
  return {
    名字: AUTO_PLACEHOLDER_NAME,
    描述: '',
    svg: '',
  };
}

function buildViewLeafSegments(viewData, targetZ) {
  const scaleLevel = Math.max(0, getScaleLevel(targetZ));
  const divisor = 10 ** scaleLevel;

  const y = Math.round(Number(viewData.y) / divisor);
  const x = Math.round(Number(viewData.x) / divisor);

  return ['环境', String(targetZ), String(y), String(x)];
}

function ensureEnvironmentLeafPlaceholderDirect(statData, leafSegments) {
  const leafPath = leafSegments.join('.');

  if (_.has(statData, leafPath)) {
    return false;
  }

  // 只补严格祖先
  for (let i = 1; i < leafSegments.length; i += 1) {
    const parentPath = leafSegments.slice(0, i).join('.');
    if (!_.has(statData, parentPath)) {
      _.set(statData, parentPath, {});
    }
  }

  _.set(statData, leafPath, buildAutoPlaceholderLeaf());
  return true;
}

function runFillForChangedView(statData, viewName, viewData) {
  const generated = {
    existingScale: 0,
    expandedScale: 0,
  };

  const baseZ = getZGroupBase(viewData.z);
  const zList = getEnvironmentZListByBase(statData, baseZ);

  if (zList.length === 0) {
    return generated;
  }

  // 先按当前基准下已存在的所有远近层级，逐层补齐
  for (const targetZ of zList) {
    const created = ensureEnvironmentLeafPlaceholderDirect(statData, buildViewLeafSegments(viewData, targetZ));

    if (created) {
      generated.existingScale += 1;
    }
  }

  // 补完后，再检查当前最高远近层级是否已有多个坐标
  const highestZ = zList[zList.length - 1];
  const highestScaleLeafCount = countEnvironmentLeafCountByZ(statData, highestZ);
  const nextScaleLevel = getScaleLevel(highestZ) + 1;

  if (highestScaleLeafCount > 1 && nextScaleLevel <= 9) {
    const nextZ = Number(baseZ) + nextScaleLevel;

    const created = ensureEnvironmentLeafPlaceholderDirect(statData, buildViewLeafSegments(viewData, nextZ));

    if (created) {
      generated.expandedScale += 1;
    }
  }

  return generated;
}

$(
  errorCatched(async () => {
    eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, (new_variables, old_variables) => {
      const statData = _.get(new_variables, 'stat_data', {});
      const changedViewNames = getChangedViewNames(new_variables, old_variables);

      if (changedViewNames.length === 0) return;

      let touchedViewCount = 0;
      let totalExistingScale = 0;
      let totalExpandedScale = 0;

      for (const viewName of changedViewNames) {
        const currentView = _.get(statData, ['视角', viewName]);

        if (!isValidView(currentView)) {
          continue;
        }

        touchedViewCount += 1;

        const generated = runFillForChangedView(statData, viewName, currentView);
        totalExistingScale += generated.existingScale;
        totalExpandedScale += generated.expandedScale;
      }

      if (totalExistingScale > 0 || totalExpandedScale > 0) {
        toastr.info(
          `[命令守卫-4] 已为 ${touchedViewCount} 个坐标变动的视角补齐 ${totalExistingScale} 个同基准远近层级坐标，并新增 ${totalExpandedScale} 个更高远近层级坐标。`,
        );
      }
    });
  }),
);
