"""In-process pub/sub for live updates. One queue per WebSocket subscriber, scoped by workspace."""

import asyncio
import logging
from collections import defaultdict

log = logging.getLogger("judgetrust.events")


class EventBus:
    def __init__(self, max_queue: int = 1000):
        self._subs: dict[str, set[asyncio.Queue]] = defaultdict(set)
        self._max = max_queue

    def subscribe(self, workspace_id: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=self._max)
        self._subs[workspace_id].add(q)
        return q

    def unsubscribe(self, workspace_id: str, q: asyncio.Queue) -> None:
        self._subs[workspace_id].discard(q)

    def publish(self, workspace_id: str, event: dict) -> None:
        for q in list(self._subs.get(workspace_id, ())):
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                # A stalled client must not block the runner. It will resync by refetching.
                log.warning("Dropping event for a slow WebSocket subscriber")
