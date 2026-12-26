use rusqlite::{Connection, OptionalExtension, Params, Row, params, types::ValueRef};
use serde_json::{Map, Value, json};
use std::{path::PathBuf, sync::Mutex};
use tauri::{App, Emitter, Manager, State};

struct StudyDb(Mutex<Connection>);

fn database_path(app: &App) -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    if let Ok(test_data_dir) = std::env::var("STUDYFLOW_DATA_DIR") {
        if !test_data_dir.trim().is_empty() {
            return Ok(PathBuf::from(test_data_dir).join("studyflow.sqlite"));
        }
    }
    #[cfg(target_os = "windows")]
    if let Ok(roaming) = std::env::var("APPDATA") {
        return Ok(PathBuf::from(roaming)
            .join("studyflow")
            .join("studyflow.sqlite"));
    }
    app.path()
        .app_data_dir()
        .map(|path| path.join("studyflow.sqlite"))
        .map_err(|error| error.to_string())
}

fn initialize_database(app: &App) -> Result<StudyDb, String> {
    let path = database_path(app)?;
    std::fs::create_dir_all(path.parent().ok_or("Invalid database path")?)
        .map_err(|error| error.to_string())?;
    let conn = Connection::open(&path).map_err(|error| {
        format!(
            "Could not open StudyFlow database at {}: {error}",
            path.display()
        )
    })?;
    initialize_schema(&conn, &path.display().to_string())?;
    Ok(StudyDb(Mutex::new(conn)))
}

fn initialize_schema(conn: &Connection, path: &str) -> Result<(), String> {
    conn.execute_batch("PRAGMA busy_timeout=5000;")
        .map_err(|error| format!("Could not configure StudyFlow database at {path}: {error}"))?;
    conn.execute_batch("PRAGMA foreign_keys=ON;")
        .map_err(|error| format!("Could not configure StudyFlow database at {path}: {error}"))?;
    let schema_version: i64 = conn
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| format!("Could not read StudyFlow database version at {path}: {error}"))?;
    if schema_version > 1 {
        return Err(format!(
            "StudyFlow database at {path} is newer than this app (schema {schema_version}). Update StudyFlow before opening this database."
        ));
    }
    if schema_version == 1 {
        return Ok(());
    }
    conn.execute_batch(
        "
        BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS subjects(id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#688b72', description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', started_at TEXT NOT NULL, duration_seconds INTEGER NOT NULL CHECK(duration_seconds >= 0));
        CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', due_date TEXT, priority TEXT NOT NULL DEFAULT 'medium', done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS habits(id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS habit_completions(habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE, day TEXT NOT NULL, PRIMARY KEY(habit_id,day));
        CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS cloud_sync_queue(user_id TEXT NOT NULL, local_session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,local_session_id));
        CREATE TABLE IF NOT EXISTS topics(id INTEGER PRIMARY KEY, subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, name TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(subject_id,name));
        CREATE TABLE IF NOT EXISTS study_plans(id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'study', starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK(ends_at>starts_at));
        CREATE TABLE IF NOT EXISTS goals(id INTEGER PRIMARY KEY, name TEXT NOT NULL, target_minutes INTEGER NOT NULL, period TEXT NOT NULL DEFAULT 'weekly', subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL);
        CREATE TABLE IF NOT EXISTS decks(id INTEGER PRIMARY KEY, name TEXT NOT NULL, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL);
        CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY, deck_id INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE, front TEXT NOT NULL, back TEXT NOT NULL, due_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, interval_days INTEGER NOT NULL DEFAULT 0, repetitions INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS exams(id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, exam_date TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '');
        CREATE TABLE IF NOT EXISTS resources(id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL, url TEXT NOT NULL, description TEXT NOT NULL DEFAULT '');
        CREATE TABLE IF NOT EXISTS maps(id INTEGER PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at); CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date); CREATE INDEX IF NOT EXISTS idx_cards_due ON cards(due_at); CREATE INDEX IF NOT EXISTS idx_plans_starts ON study_plans(starts_at); CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at);
        PRAGMA user_version=1;
        COMMIT;",
    )
    .map_err(|error| format!("Could not initialize StudyFlow database at {path}: {error}"))?;
    Ok(())
}

fn row_value(row: &Row<'_>, columns: &[String]) -> rusqlite::Result<Value> {
    let mut object = Map::new();
    for (index, name) in columns.iter().enumerate() {
        let value = match row.get_ref(index)? {
            ValueRef::Null => Value::Null,
            ValueRef::Integer(value) => json!(value),
            ValueRef::Real(value) => json!(value),
            ValueRef::Text(value) => json!(String::from_utf8_lossy(value).to_string()),
            ValueRef::Blob(value) => json!(value),
        };
        object.insert(name.clone(), value);
    }
    Ok(Value::Object(object))
}

fn query<P: Params>(conn: &Connection, sql: &str, values: P) -> Result<Value, String> {
    let mut statement = conn.prepare(sql).map_err(|error| error.to_string())?;
    let columns = statement
        .column_names()
        .iter()
        .map(|name| name.to_string())
        .collect::<Vec<_>>();
    let result = statement
        .query_map(values, |row| row_value(row, &columns))
        .map_err(|error| error.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|error| error.to_string())?;
    Ok(json!(result))
}

fn execute<P: Params>(conn: &Connection, sql: &str, values: P) -> Result<Value, String> {
    let result = conn
        .execute(sql, values)
        .map_err(|error| error.to_string())?;
    Ok(json!({"changes": result, "lastInsertRowid": conn.last_insert_rowid()}))
}

fn string(input: &Value, key: &str, limit: usize) -> Result<String, String> {
    let value = input.get(key).and_then(Value::as_str).unwrap_or("").trim();
    if value.is_empty() || value.chars().count() > limit {
        return Err(format!("{key} must contain 1 to {limit} characters"));
    }
    Ok(value.to_string())
}

fn optional_string(input: &Value, key: &str, limit: usize) -> String {
    input
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .chars()
        .take(limit)
        .collect()
}

fn valid_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

fn number(input: &Value, key: &str, min: i64, max: i64) -> Result<i64, String> {
    let value = input
        .get(key)
        .and_then(Value::as_i64)
        .ok_or_else(|| format!("Invalid {key}"))?;
    if value < min || value > max {
        return Err(format!("Invalid {key}"));
    }
    Ok(value)
}

fn nullable_id(input: &Value, key: &str) -> Result<Option<i64>, String> {
    match input.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(value)) if value.is_empty() => Ok(None),
        Some(value) => value
            .as_i64()
            .filter(|id| *id > 0)
            .map(Some)
            .ok_or_else(|| format!("Invalid {key}")),
    }
}

fn run_command(conn: &Connection, command: &str, input: Value) -> Result<Value, String> {
    let id = || number(&input, "id", 1, i64::MAX);
    match command {
        "home:load" => Ok(json!({
            "subjects": query(conn,"SELECT * FROM subjects ORDER BY name",())?,
            "sessions": query(conn,"SELECT s.*,x.name subject,x.color subject_color FROM sessions s LEFT JOIN subjects x ON x.id=s.subject_id ORDER BY started_at DESC LIMIT 200",())?,
            "tasks": query(conn,"SELECT t.*,x.name subject FROM tasks t LEFT JOIN subjects x ON x.id=t.subject_id ORDER BY done,due_date IS NULL,due_date,priority",())?
        })),
        "subjects:list" => query(
            conn,
            "SELECT s.*,COUNT(t.id) topic_count FROM subjects s LEFT JOIN topics t ON t.subject_id=s.id GROUP BY s.id ORDER BY s.name",
            (),
        ),
        "subjects:create" => {
            let name = string(&input, "name", 100)?;
            let description = optional_string(&input, "description", 1000);
            let color = input
                .get("color")
                .and_then(Value::as_str)
                .filter(|value| valid_color(value))
                .unwrap_or("#a3e635");
            execute(
                conn,
                "INSERT INTO subjects(name,description,color) VALUES(?1,?2,?3)",
                params![name, description, color],
            )
        }
        "subjects:update" => {
            let subject_id = id()?;
            let name = string(&input, "name", 100)?;
            let description = optional_string(&input, "description", 1000);
            let color = input
                .get("color")
                .and_then(Value::as_str)
                .filter(|value| valid_color(value))
                .unwrap_or("#a3e635");
            execute(
                conn,
                "UPDATE subjects SET name=?1,description=?2,color=?3 WHERE id=?4",
                params![name, description, color, subject_id],
            )
        }
        "subjects:delete" => execute(conn, "DELETE FROM subjects WHERE id=?1", params![id()?]),
        "topics:list" => query(
            conn,
            "SELECT * FROM topics WHERE subject_id=?1 ORDER BY name",
            params![number(&input, "subjectId", 1, i64::MAX)?],
        ),
        "topics:create" => execute(
            conn,
            "INSERT INTO topics(subject_id,name) VALUES(?1,?2)",
            params![
                number(&input, "subjectId", 1, i64::MAX)?,
                string(&input, "name", 100)?
            ],
        ),
        "topics:update" => execute(
            conn,
            "UPDATE topics SET name=?1,done=?2 WHERE id=?3",
            params![
                string(&input, "name", 100)?,
                i64::from(input.get("done").and_then(Value::as_bool).unwrap_or(false)),
                id()?
            ],
        ),
        "topics:delete" => execute(conn, "DELETE FROM topics WHERE id=?1", params![id()?]),
        "tasks:list" => query(
            conn,
            "SELECT t.*,x.name subject FROM tasks t LEFT JOIN subjects x ON x.id=t.subject_id ORDER BY done,due_date IS NULL,due_date,priority",
            (),
        ),
        "tasks:create" => {
            let title = string(&input, "title", 200)?;
            let description = optional_string(&input, "description", 4000);
            let due = input
                .get("dueDate")
                .and_then(Value::as_str)
                .map(str::to_string);
            let subject = nullable_id(&input, "subjectId")?;
            let priority = input
                .get("priority")
                .and_then(Value::as_str)
                .filter(|value| ["low", "medium", "high"].contains(value))
                .unwrap_or("medium");
            execute(
                conn,
                "INSERT INTO tasks(title,description,due_date,subject_id,priority) VALUES(?1,?2,?3,?4,?5)",
                params![title, description, due, subject, priority],
            )
        }
        "tasks:update" => {
            let title = string(&input, "title", 200)?;
            let description = optional_string(&input, "description", 4000);
            let due = input
                .get("dueDate")
                .and_then(Value::as_str)
                .map(str::to_string);
            let subject = nullable_id(&input, "subjectId")?;
            let priority = input
                .get("priority")
                .and_then(Value::as_str)
                .filter(|value| ["low", "medium", "high"].contains(value))
                .unwrap_or("medium");
            execute(
                conn,
                "UPDATE tasks SET title=?1,description=?2,due_date=?3,subject_id=?4,priority=?5,done=?6 WHERE id=?7",
                params![
                    title,
                    description,
                    due,
                    subject,
                    priority,
                    i64::from(input.get("done").and_then(Value::as_bool).unwrap_or(false)),
                    id()?
                ],
            )
        }
        "tasks:toggle" => execute(
            conn,
            "UPDATE tasks SET done=CASE done WHEN 0 THEN 1 ELSE 0 END WHERE id=?1",
            params![id()?],
        ),
        "tasks:delete" => execute(conn, "DELETE FROM tasks WHERE id=?1", params![id()?]),
        "sessions:list" => query(
            conn,
            "SELECT s.*,x.name subject,x.color subject_color FROM sessions s LEFT JOIN subjects x ON x.id=s.subject_id ORDER BY started_at DESC",
            (),
        ),
        "sessions:create" => {
            let title = string(&input, "title", 200)?;
            let duration = number(&input, "durationSeconds", 1, 28800)?;
            let subject = nullable_id(&input, "subjectId")?;
            let notes = optional_string(&input, "notes", 10000);
            let started = string(&input, "startedAt", 40)?;
            let tx = conn
                .unchecked_transaction()
                .map_err(|error| error.to_string())?;
            tx.execute("INSERT INTO sessions(subject_id,title,notes,started_at,duration_seconds) VALUES(?1,?2,?3,?4,?5)",params![subject,title,notes,started,duration]).map_err(|error|error.to_string())?;
            let session_id = tx.last_insert_rowid();
            if let Some(user) = input.get("cloudUserId").and_then(Value::as_str) {
                if user.len() <= 100 {
                    tx.execute("INSERT OR IGNORE INTO cloud_sync_queue(user_id,local_session_id) VALUES(?1,?2)",params![user,session_id]).map_err(|error|error.to_string())?;
                }
            }
            tx.commit().map_err(|error| error.to_string())?;
            Ok(json!({"lastInsertRowid":session_id}))
        }
        "sync:pending" => query(
            conn,
            "SELECT q.local_session_id,s.started_at,s.duration_seconds FROM cloud_sync_queue q JOIN sessions s ON s.id=q.local_session_id WHERE q.user_id=?1 ORDER BY q.created_at",
            params![string(&input, "userId", 100)?],
        ),
        "sync:complete" => execute(
            conn,
            "DELETE FROM cloud_sync_queue WHERE user_id=?1 AND local_session_id=?2",
            params![
                string(&input, "userId", 100)?,
                number(&input, "sessionId", 1, i64::MAX)?
            ],
        ),
        "notes:list" => query(
            conn,
            "SELECT n.*,s.name subject FROM notes n LEFT JOIN subjects s ON s.id=n.subject_id ORDER BY n.updated_at DESC",
            (),
        ),
        "notes:create" => execute(
            conn,
            "INSERT INTO notes(subject_id,title,body) VALUES(?1,?2,?3)",
            params![
                nullable_id(&input, "subjectId")?,
                string(&input, "title", 200)?,
                optional_string(&input, "body", 100000)
            ],
        ),
        "notes:update" => execute(
            conn,
            "UPDATE notes SET title=?1,body=?2,subject_id=?3,updated_at=CURRENT_TIMESTAMP WHERE id=?4",
            params![
                string(&input, "title", 200)?,
                optional_string(&input, "body", 100000),
                nullable_id(&input, "subjectId")?,
                id()?
            ],
        ),
        "notes:delete" => execute(conn, "DELETE FROM notes WHERE id=?1", params![id()?]),
        "decks:list" => query(
            conn,
            "SELECT d.*,s.name subject,(SELECT COUNT(*) FROM cards c WHERE c.deck_id=d.id) card_count,(SELECT COUNT(*) FROM cards c WHERE c.deck_id=d.id AND c.due_at<=datetime('now')) due_count FROM decks d LEFT JOIN subjects s ON s.id=d.subject_id ORDER BY d.name",
            (),
        ),
        "decks:create" => execute(
            conn,
            "INSERT INTO decks(name,subject_id) VALUES(?1,?2)",
            params![
                string(&input, "name", 100)?,
                nullable_id(&input, "subjectId")?
            ],
        ),
        "decks:update" => execute(
            conn,
            "UPDATE decks SET name=?1,subject_id=?2 WHERE id=?3",
            params![
                string(&input, "name", 100)?,
                nullable_id(&input, "subjectId")?,
                id()?
            ],
        ),
        "decks:delete" => execute(conn, "DELETE FROM decks WHERE id=?1", params![id()?]),
        "cards:list" => query(
            conn,
            "SELECT * FROM cards WHERE deck_id=?1 ORDER BY due_at,id",
            params![number(&input, "deckId", 1, i64::MAX)?],
        ),
        "cards:create" => execute(
            conn,
            "INSERT INTO cards(deck_id,front,back) VALUES(?1,?2,?3)",
            params![
                number(&input, "deckId", 1, i64::MAX)?,
                string(&input, "front", 10000)?,
                string(&input, "back", 10000)?
            ],
        ),
        "cards:update" => execute(
            conn,
            "UPDATE cards SET front=?1,back=?2 WHERE id=?3",
            params![
                string(&input, "front", 10000)?,
                string(&input, "back", 10000)?,
                id()?
            ],
        ),
        "cards:review" => {
            let correct = input
                .get("correct")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            execute(
                conn,
                "UPDATE cards SET repetitions=CASE WHEN ?1 THEN repetitions+1 ELSE 0 END, interval_days=CASE WHEN ?2 THEN CASE repetitions WHEN 0 THEN 1 WHEN 1 THEN 3 ELSE min(interval_days*2,365) END ELSE 0 END, due_at=datetime('now',CASE WHEN ?3 THEN '+' || CASE repetitions WHEN 0 THEN 1 WHEN 1 THEN 3 ELSE min(interval_days*2,365) END || ' days' ELSE '+10 minutes' END) WHERE id=?4",
                params![correct, correct, correct, id()?],
            )
        }
        "cards:delete" => execute(conn, "DELETE FROM cards WHERE id=?1", params![id()?]),
        "plans:list" => query(
            conn,
            "SELECT p.*,s.name subject FROM study_plans p LEFT JOIN subjects s ON s.id=p.subject_id ORDER BY starts_at",
            (),
        ),
        "plans:create" => {
            let starts = string(&input, "startsAt", 40)?;
            let ends = string(&input, "endsAt", 40)?;
            if ends <= starts {
                return Err("End time must follow start time".into());
            };
            let kind = input
                .get("kind")
                .and_then(Value::as_str)
                .filter(|value| *value == "task")
                .unwrap_or("study");
            execute(
                conn,
                "INSERT INTO study_plans(subject_id,title,kind,starts_at,ends_at,notes) VALUES(?1,?2,?3,?4,?5,?6)",
                params![
                    nullable_id(&input, "subjectId")?,
                    string(&input, "title", 200)?,
                    kind,
                    starts,
                    ends,
                    optional_string(&input, "notes", 5000)
                ],
            )
        }
        "plans:update" => {
            let starts = string(&input, "startsAt", 40)?;
            let ends = string(&input, "endsAt", 40)?;
            if ends <= starts {
                return Err("End time must follow start time".into());
            };
            let kind = input
                .get("kind")
                .and_then(Value::as_str)
                .filter(|value| *value == "task")
                .unwrap_or("study");
            execute(
                conn,
                "UPDATE study_plans SET subject_id=?1,title=?2,kind=?3,starts_at=?4,ends_at=?5,notes=?6 WHERE id=?7",
                params![
                    nullable_id(&input, "subjectId")?,
                    string(&input, "title", 200)?,
                    kind,
                    starts,
                    ends,
                    optional_string(&input, "notes", 5000),
                    id()?
                ],
            )
        }
        "plans:delete" => execute(conn, "DELETE FROM study_plans WHERE id=?1", params![id()?]),
        "focus-templates:get" => {
            let value: Option<String> = conn
                .query_row(
                    "SELECT value FROM settings WHERE key='focus_templates'",
                    [],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|error| error.to_string())?;
            Ok(json!(value.unwrap_or_else(|| "[]".into())))
        }
        "focus-templates:save" => {
            let value = input
                .get("templates")
                .cloned()
                .unwrap_or_else(|| json!([]))
                .to_string();
            if value.len() > 200000 {
                return Err("Template collection is too large".into());
            };
            execute(
                conn,
                "INSERT INTO settings(key,value) VALUES('focus_templates',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                params![value],
            )
        }
        "timer-state:get" => {
            let value: Option<String> = conn
                .query_row(
                    "SELECT value FROM settings WHERE key='timer_state'",
                    [],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|error| error.to_string())?;
            Ok(value.map_or(Value::Null, |value| json!(value)))
        }
        "timer-state:save" => {
            let value = input
                .get("state")
                .cloned()
                .unwrap_or(Value::Null)
                .to_string();
            if value.len() > 10000 {
                return Err("Invalid timer state".into());
            };
            execute(
                conn,
                "INSERT INTO settings(key,value) VALUES('timer_state',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                params![value],
            )
        }
        _ => Err(format!("Unknown StudyFlow command: {command}")),
    }
}

#[tauri::command]
fn database_command(
    db: State<'_, StudyDb>,
    command: String,
    input: Option<Value>,
) -> Result<Value, String> {
    let conn =
        db.0.lock()
            .map_err(|_| "Database lock was poisoned".to_string())?;
    run_command(&conn, &command, input.unwrap_or(Value::Null))
}

#[tauri::command]
fn backup_database(db: State<'_, StudyDb>, target: String) -> Result<(), String> {
    let conn =
        db.0.lock()
            .map_err(|_| "Database lock was poisoned".to_string())?;
    conn.execute("VACUUM INTO ?1", params![target])
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(url) = argv.iter().find(|value| value.starts_with("studyflow://")) {
                let _ = app.emit("studyflow:auth-url", url.clone());
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            app.manage(initialize_database(app).map_err(std::io::Error::other)?);
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![database_command, backup_database])
        .run(tauri::generate_context!())
        .expect("error while building StudyFlow");
}

#[cfg(test)]
mod tests {
    use super::{initialize_schema, run_command};
    use rusqlite::Connection;
    use serde_json::{Value, json};

    fn test_db() -> Connection {
        let conn = Connection::open_in_memory().expect("open in-memory database");
        initialize_schema(&conn, "<memory>").expect("initialize schema");
        conn
    }

    #[test]
    fn schema_is_versioned_and_safe_to_initialize_twice() {
        let conn = test_db();
        run_command(
            &conn,
            "subjects:create",
            json!({"name":"Biology","color":"#a3e635"}),
        )
        .expect("create subject");

        initialize_schema(&conn, "<memory>").expect("second initialization is a no-op");
        let names: Value = run_command(&conn, "subjects:list", Value::Null).expect("list subjects");
        assert_eq!(names[0]["name"], "Biology");
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .expect("read schema version");
        assert_eq!(version, 1);
    }

    #[test]
    fn completed_session_and_cloud_queue_entry_commit_together() {
        let conn = test_db();
        let subject = run_command(&conn, "subjects:create", json!({"name":"Math"}))
            .expect("create subject")["lastInsertRowid"]
            .as_i64()
            .expect("subject id");

        let created = run_command(
            &conn,
            "sessions:create",
            json!({
                "title":"Algebra",
                "durationSeconds":1500,
                "subjectId":subject,
                "notes":"Practice set",
                "startedAt":"2026-12-26T10:00:00.000Z",
                "cloudUserId":"user-1"
            }),
        )
        .expect("create completed session");
        let session_id = created["lastInsertRowid"].as_i64().expect("session id");
        let pending = run_command(&conn, "sync:pending", json!({"userId":"user-1"}))
            .expect("load pending sync records");

        assert_eq!(pending.as_array().expect("pending rows").len(), 1);
        assert_eq!(pending[0]["local_session_id"], session_id);
        assert_eq!(pending[0]["duration_seconds"], 1500);
    }

    #[test]
    fn app_refuses_to_open_a_database_from_a_newer_schema() {
        let conn = Connection::open_in_memory().expect("open in-memory database");
        conn.execute_batch("PRAGMA user_version=2;")
            .expect("set future schema version");
        let error = initialize_schema(&conn, "<memory>").expect_err("reject newer schema");
        assert!(error.contains("newer than this app"));
    }
}
