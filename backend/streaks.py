"""Small calendar-day helpers shared by focus sessions and habits."""
from __future__ import annotations

from datetime import date, timedelta


def previous_day(day: str) -> str:
    return (date.fromisoformat(day) - timedelta(days=1)).isoformat()


def streak_for(days: set[str], today: str) -> int:
    """Count consecutive days ending today. If today is not done yet, start at
    yesterday so an in-progress day does not break the streak."""
    cursor = today if today in days else previous_day(today)
    count = 0
    while cursor in days:
        count += 1
        cursor = previous_day(cursor)
    return count
