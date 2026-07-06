const MAP_PLACE_HOLD_IMPL_TAG = '<MapPlaceHoldImpl/>';
const MAP_PLACE_HOLD_BUTTON = '补齐最新楼<MapPlaceHoldImpl/>';

let syncingMapPlaceHoldTag = false;

function ensureMapPlaceHoldTagAtEnd(messageText) {
  const plain = String(messageText ?? '');
  if (plain.includes(MAP_PLACE_HOLD_IMPL_TAG)) {
    return null;
  }
  const trimmedEnd = plain.replace(/\s+$/u, '');
  if (!trimmedEnd) {
    return MAP_PLACE_HOLD_IMPL_TAG;
  }
  return `${trimmedEnd}\n${MAP_PLACE_HOLD_IMPL_TAG}`;
}

async function appendMapPlaceHoldTagToLatestMessage(options = {}) {
  const manual = options.manual === true;

  if (syncingMapPlaceHoldTag) {
    return;
  }

  const latestMessage = TavernHelper.getChatMessages('-1')?.[0];
  if (!latestMessage) {
    if (manual) {
      toastr.info('[MapPlaceHold] 当前没有可处理的楼层。');
    }
    return;
  }

  const nextMessageText = ensureMapPlaceHoldTagAtEnd(latestMessage.message);
  if (!nextMessageText) {
    if (manual) {
      toastr.info('[MapPlaceHold] 最新楼已包含 <MapPlaceHoldImpl/>。');
    }
    return;
  }

  syncingMapPlaceHoldTag = true;
  try {
    await TavernHelper.setChatMessage(
      {
        message: nextMessageText,
      },
      latestMessage.message_id,
      { refresh: 'all' },
    );

    if (manual) {
      toastr.success('[MapPlaceHold] 已为最新楼补齐 <MapPlaceHoldImpl/>。');
    }
  } catch (error) {
    console.warn('[MapPlaceHold] 补齐 <MapPlaceHoldImpl/> 失败：', error);
    if (manual) {
      toastr.error('[MapPlaceHold] 补齐失败，请查看控制台。');
    }
  } finally {
    syncingMapPlaceHoldTag = false;
  }
}

$(() => {
  appendInexistentScriptButtons([
    { name: MAP_PLACE_HOLD_BUTTON, visible: true },
  ]);

  eventOn(getButtonEvent(MAP_PLACE_HOLD_BUTTON), () => {
    void appendMapPlaceHoldTagToLatestMessage({ manual: true });
  });

  eventOn(tavern_events.MESSAGE_RECEIVED, () => {
    void appendMapPlaceHoldTagToLatestMessage({ manual: false });
  });
});
