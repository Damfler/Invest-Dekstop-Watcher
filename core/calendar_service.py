"""Per-feed failures retain matching events until the next refresh."""
import logging


class CalendarBatch:
    def __init__(self, previous, start, end):
        self.previous = previous
        self.start, self.end = start, end
        self.failed = False
        self.retained = []
        self.responses = {}

    def read(self, method, account, figi, qty, kinds, *args):
        key = (method, figi, args)
        if key not in self.responses:
            try:
                self.responses[key] = method(figi, *args)
            except Exception as exc:
                logging.getLogger("stack.calendar").warning("Calendar %s: %s", figi, type(exc).__name__)
                self.responses[key] = None
        result = self.responses[key]
        if result is None:
            self.failed = True
            for event in self.previous:
                if (event.get("account_id") == account and event.get("figi") == figi
                        and event["type"] in kinds and event.get("date")
                        and self.start <= event["date"] <= self.end):
                    self.retained.append(dict(event, qty=qty, stale=True))
        return result
