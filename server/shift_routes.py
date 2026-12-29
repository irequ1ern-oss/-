"""Practice trips. All offsets are wall minutes relative to the shift's Moscow date."""
from datetime import date

from . import rail_calendar
from .calendar import minute


def routes(g, day, p):
    first = minute(p["start"]) if p.get("start") else None
    end = minute(p["end"]) if p.get("end") else None
    directions = {"in": [], "out": []}
    if not p.get("rail"):
        return directions
    aliases = {}
    days = range(max(1, day.toordinal() - 1), min(date.max.toordinal(), day.toordinal() + 1) + 1)
    for t in (t for ordinal in days for t in rail_calendar.for_day(g, date.fromordinal(ordinal))):
        way = t["direction"]
        if t.get("cancelled") or (first if way == "in" else end) is None:
            continue
        offset = (date.fromisoformat(t["date"]) - day).days
        delta = offset * 1440 + t.get("delay", 0)
        dep = minute(t["departure"]) + delta
        arr = minute(t["arrival"]) + delta + (1440 if t.get("overnight") else 0)
        origin, transfer = p["home_minutes"], p["site_minutes"]
        if way == "out":
            origin, transfer = transfer, origin
        leave = dep - origin - p.get("margin", 20)
        latest = dep - origin - p.get("boarding", 15)
        finish = arr + transfer
        if way == "in":
            # Include overnight services and late alternatives, never a previous day's commute.
            if finish < first - 720 or finish >= (end or first + 360) or leave < -1440:
                continue
        elif latest < end or dep > end + 720:
            continue
        else:
            leave = max(end, leave)
        if g.get("_personal_calendar"):
            # Keep a pinned service selected if a dated adjustment changes its record id.
            aliases[rail_calendar.base_id(t)] = t["_id"]
        directions[way].append(dict(id=t["_id"], number=t["number"], dep=dep, arr=arr,
                                    leave=leave, latest=latest, finish=finish, delay=t.get("delay", 0)))
    for way, choices in directions.items():
        # Latest service that gets to work on time, otherwise the smallest possible delay.
        if way == "in":
            choices.sort(key=lambda t: (0, -t["dep"], t["finish"]) if t["finish"] <= first
                         else (1, t["finish"], t["dep"]))
        else:
            choices.sort(key=lambda t: (t["dep"], t["finish"]))
        pick = next((r for r in g["shift_ride"] if r["date"] == str(day) and r["direction"] == way), None)
        if pick:
            for i, t in enumerate(choices):
                if t["id"] == aliases.get(pick["trip"], pick["trip"]):
                    if pick.get("after") is not None and pick["after"] <= t["latest"]:
                        t["leave"] = max(t["leave"], pick["after"])
                    choices.insert(0, choices.pop(i))
                    break
    return directions


def timing(p, choices):
    """Apply direct durations only when no service is available for that leg."""
    to_work = next(iter(choices["in"]), None)
    to_home = next(iter(choices["out"]), None)
    leave = to_work["leave"] if to_work else None
    if not to_work and p.get("start") and p.get("to_site") is not None:
        leave = minute(p["start"]) - p["to_site"]
    direct = p.get("from_site") is not None or (not p.get("rail") and p.get("to_site") is not None)
    back = to_home["leave"] if to_home else (
        minute(p["end"]) if p.get("end") and direct else None)
    return leave, back
