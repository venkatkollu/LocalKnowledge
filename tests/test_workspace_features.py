"""Workspace productivity features: notes, tasks, focus sessions and habits."""
from __future__ import annotations


def test_notes_crud_search_and_isolation(client):
    created = client.post(
        "/api/notes",
        json={"title": "DBMS patterns", "body": "Normalization every year", "tags": ["#DBMS", "exam"]},
    )
    assert created.status_code == 201, created.text
    note = created.json()["note"]
    assert note["tags"] == ["DBMS", "exam"]
    assert note["pinned"] is False

    second = client.post("/api/notes", json={"title": "OS notes", "body": "Paging and TLB"}).json()["note"]

    listed = client.get("/api/notes").json()["notes"]
    assert {item["id"] for item in listed} == {note["id"], second["id"]}

    tagged = client.get("/api/notes", params={"tag": "dbms"}).json()["notes"]
    assert [item["id"] for item in tagged] == [note["id"]]

    searched = client.get("/api/notes", params={"q": "TLB"}).json()["notes"]
    assert [item["id"] for item in searched] == [second["id"]]

    updated = client.patch(
        f"/api/notes/{note['id']}",
        json={"title": "DBMS blueprint", "pinned": True, "color": "rose", "tags": ["exam"]},
    )
    assert updated.status_code == 200
    assert updated.json()["note"]["pinned"] is True
    assert updated.json()["note"]["color"] == "rose"
    assert updated.json()["note"]["title"] == "DBMS blueprint"

    other_workspace = client.get("/api/notes", headers={"X-Workspace-ID": "other"}).json()["notes"]
    assert other_workspace == []

    assert client.delete(f"/api/notes/{note['id']}").status_code == 204
    assert client.delete(f"/api/notes/{note['id']}").status_code == 404
    remaining = client.get("/api/notes").json()["notes"]
    assert [item["id"] for item in remaining] == [second["id"]]


def test_tasks_crud_and_summary(client):
    today = "2026-12-22"
    overdue = client.post(
        "/api/tasks",
        json={"title": "Revise normalization", "due_date": "2026-12-20", "priority": "high", "tag": "DBMS"},
    )
    assert overdue.status_code == 201, overdue.text
    due_today = client.post("/api/tasks", json={"title": "Solve 2023 paper", "due_date": today}).json()["task"]
    someday = client.post("/api/tasks", json={"title": "Read chapter 9"}).json()["task"]

    tasks = client.get("/api/tasks").json()["tasks"]
    assert len(tasks) == 3

    toggled = client.patch(f"/api/tasks/{due_today['id']}", json={"done": True})
    assert toggled.json()["task"]["done"] is True

    cleared = client.patch(f"/api/tasks/{someday['id']}", json={"due_date": None})
    assert cleared.json()["task"]["due_date"] is None

    summary = client.get("/api/workspace/summary", params={"day": today}).json()
    assert summary["tasks"]["open_today"] == 0
    assert summary["tasks"]["overdue"] == 1
    assert summary["tasks"]["done_today"] == 1
    assert summary["tasks"]["agenda"][0]["title"] == "Revise normalization"

    assert client.delete(f"/api/tasks/{due_today['id']}").status_code == 204
    assert client.delete(f"/api/tasks/{due_today['id']}").status_code == 404
    assert client.post("/api/tasks", json={"title": "Bad date", "due_date": "2026-13-40"}).status_code == 422


def test_focus_sessions_and_streak(client):
    today = "2026-12-22"
    for day, minutes in ((today, 25), ("2026-12-21", 25), ("2026-12-20", 25), ("2026-12-18", 25)):
        created = client.post(
            "/api/focus/sessions", json={"mode": "focus", "minutes": minutes, "day": day, "ended_at": 1_700_000_000_000}
        )
        assert created.status_code == 201, created.text
    client.post("/api/focus/sessions", json={"mode": "short", "minutes": 5, "day": today})

    sessions = client.get("/api/focus/sessions").json()["sessions"]
    assert len(sessions) == 5

    summary = client.get("/api/workspace/summary", params={"day": today}).json()
    assert summary["focus"]["today_minutes"] == 25
    assert summary["focus"]["today_sessions"] == 1
    assert summary["focus"]["streak"] == 3

    session_id = sessions[0]["id"]
    assert client.delete(f"/api/focus/sessions/{session_id}").status_code == 204
    assert client.delete(f"/api/focus/sessions/{session_id}").status_code == 404


def test_habits_toggle_streak_and_delete(client):
    today = "2026-12-22"
    created = client.post("/api/habits", json={"name": "Read 20 pages", "color": "#E6EEE7"})
    assert created.status_code == 201, created.text
    habit = created.json()["habit"]

    for day in (today, "2026-12-21", "2026-12-19"):
        toggled = client.put(f"/api/habits/{habit['id']}/days/{day}", json={"done": True})
        assert toggled.status_code == 200
        assert toggled.json()["habit"]["total"] == len(toggled.json()["habit"]["days"])

    habits = client.get("/api/habits").json()["habits"]
    assert habits[0]["days"] == {today: True, "2026-12-21": True, "2026-12-19": True}

    summary = client.get("/api/workspace/summary", params={"day": today}).json()
    assert summary["habits"] == {"count": 1, "done_today": 1, "best_streak": 2}

    untoggled = client.put(f"/api/habits/{habit['id']}/days/{today}", json={"done": False})
    assert untoggled.json()["habit"]["days"] == {"2026-12-21": True, "2026-12-19": True}

    assert client.put(f"/api/habits/{habit['id']}/days/not-a-day", json={"done": True}).status_code == 400
    assert client.put("/api/habits/missing/days/2026-12-22", json={"done": True}).status_code == 404

    assert client.delete(f"/api/habits/{habit['id']}").status_code == 204
    assert client.get("/api/habits").json()["habits"] == []
    other = client.get("/api/habits", headers={"X-Workspace-ID": "other"}).json()["habits"]
    assert other == []
