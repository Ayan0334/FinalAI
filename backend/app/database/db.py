"""
FinalAI — SQLite Event Persistence

Records all simulation events including emergency lifecycle,
signal changes, and vehicle events. CSV export included.
"""
from __future__ import annotations
import csv
import io
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import List, Optional

DB_PATH = Path(__file__).parent.parent.parent / "finalai.db"


def init_db():
    with _conn() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS events (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                ts          REAL NOT NULL,
                event_type  TEXT NOT NULL,
                record_id   TEXT,
                vehicle_id  TEXT,
                description TEXT
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS emergency_records (
                id               TEXT PRIMARY KEY,
                ambulance_id     TEXT,
                start_time       REAL,
                end_time         REAL,
                hospital_id      TEXT,
                hospital_name    TEXT,
                distance         REAL,
                travel_time      REAL,
                intersections    TEXT,
                signal_count     INTEGER,
                cancelled        INTEGER,
                message          TEXT,
                stage            TEXT NOT NULL DEFAULT ''
            )
        """)
        # Upgrade databases created by earlier versions without deleting history.
        columns = {row[1] for row in conn.execute("PRAGMA table_info(emergency_records)").fetchall()}
        if "stage" not in columns:
            conn.execute("ALTER TABLE emergency_records ADD COLUMN stage TEXT NOT NULL DEFAULT ''")

        # A previous process cannot resume an in-progress simulation after a
        # restart. Mark unfinished persisted missions as interrupted so history
        # does not incorrectly claim they are still running.
        conn.execute(
            "UPDATE emergency_records "
            "SET end_time = COALESCE(end_time, ?), "
            "stage = CASE WHEN stage IS NULL OR stage = '' OR stage = 'Ambulance En Route' "
            "THEN 'Emergency Interrupted' ELSE stage END, "
            "message = CASE WHEN message IS NULL OR message = '' "
            "THEN 'Application restarted before the emergency finished.' ELSE message END "
            "WHERE end_time IS NULL AND COALESCE(cancelled, 0) = 0",
            (time.time(),),
        )
        conn.commit()


@contextmanager
def _conn():
    conn = sqlite3.connect(str(DB_PATH))
    try:
        yield conn
    finally:
        conn.close()


def log_event(event_type: str, record_id: str, vehicle_id: str, description: str):
    with _conn() as conn:
        conn.execute(
            "INSERT INTO events (ts, event_type, record_id, vehicle_id, description) "
            "VALUES (?, ?, ?, ?, ?)",
            (time.time(), event_type, record_id, vehicle_id, description)
        )
        conn.commit()


def save_emergency_record(record: dict):
    route = record.get("route") or {}
    with _conn() as conn:
        conn.execute(
            """INSERT OR REPLACE INTO emergency_records
               (id, ambulance_id, start_time, end_time, hospital_id, hospital_name,
                distance, travel_time, intersections, signal_count, cancelled, message, stage)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                record["id"],
                record["ambulance_id"],
                record["start_time"],
                record.get("end_time"),
                record.get("hospital_id", ""),
                record.get("hospital_name", ""),
                route.get("total_distance", 0),
                record.get("elapsed_seconds", 0),
                ",".join(record.get("intersections_cleared", [])),
                record.get("signal_activations", 0),
                int(record.get("cancelled", False)),
                record.get("completion_message", ""),
                record.get("stage", ""),
            )
        )
        conn.commit()


def get_events(limit: int = 100) -> List[dict]:
    with _conn() as conn:
        rows = conn.execute(
            "SELECT id, ts, event_type, record_id, vehicle_id, description "
            "FROM events ORDER BY ts DESC LIMIT ?",
            (limit,)
        ).fetchall()
    return [
        {
            "id": r[0],
            "ts": r[1],
            "event_type": r[2],
            "record_id": r[3],
            "vehicle_id": r[4],
            "description": r[5],
        }
        for r in rows
    ]


def get_emergency_records() -> List[dict]:
    with _conn() as conn:
        rows = conn.execute(
            "SELECT id, ambulance_id, start_time, end_time, hospital_id, hospital_name, "
            "distance, travel_time, intersections, signal_count, cancelled, message, stage "
            "FROM emergency_records ORDER BY start_time DESC"
        ).fetchall()
    records = []
    for r in rows:
        cancelled = bool(r[10])
        stage = r[12] or ""
        if cancelled:
            status = "Cancelled"
        elif stage == "Emergency Failed":
            status = "Failed"
        elif stage == "Emergency Interrupted":
            status = "Interrupted"
        elif r[3] is not None:
            status = "Completed"
        else:
            status = "In progress"
        records.append({
            "id": r[0], "ambulance_id": r[1],
            "start_time": r[2], "end_time": r[3],
            "hospital_id": r[4], "hospital_name": r[5],
            "distance": r[6], "travel_time": r[7],
            "intersections": r[8], "signal_count": r[9],
            "cancelled": cancelled, "message": r[11],
            "stage": stage, "status": status,
        })
    return records


def export_csv() -> str:
    records = get_emergency_records()
    output = io.StringIO()
    if not records:
        return ""
    writer = csv.DictWriter(output, fieldnames=list(records[0].keys()))
    writer.writeheader()
    writer.writerows(records)
    return output.getvalue()
