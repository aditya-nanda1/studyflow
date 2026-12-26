import Database from 'better-sqlite3';
import { app } from 'electron';
import { join } from 'node:path';

let db: Database.Database;
export function openDatabase() {
  db = new Database(join(app.getPath('userData'), 'studyflow.sqlite'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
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
  `);
}
const text=(v:unknown,max:number)=>{if(typeof v!=='string'||v.trim().length<1||v.length>max)throw new Error(`Text must be 1–${max} characters`);return v.trim()};
const id=(v:unknown)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1)throw new Error('Invalid record id');return n};
const nullableId=(v:unknown)=>v===null||v===undefined||v===''?null:id(v);
const minutes=(v:unknown,min=0,max=480)=>{const n=Number(v);if(!Number.isInteger(n)||n<min||n>max)throw new Error('Invalid duration');return n};
export const repository={
  home(){const subjects=db.prepare('SELECT * FROM subjects ORDER BY name').all();const sessions=db.prepare('SELECT s.*,x.name subject,x.color subject_color FROM sessions s LEFT JOIN subjects x ON x.id=s.subject_id ORDER BY started_at DESC LIMIT 200').all();const tasks=db.prepare('SELECT t.*,x.name subject FROM tasks t LEFT JOIN subjects x ON x.id=t.subject_id ORDER BY done,due_date IS NULL,due_date,priority').all();return{subjects,sessions,tasks}},
  getSubjects(){return db.prepare('SELECT s.*,COUNT(t.id) topic_count FROM subjects s LEFT JOIN topics t ON t.subject_id=s.id GROUP BY s.id ORDER BY s.name').all()},
  createSubject(input:any){const name=text(input?.name,100);const description=typeof input?.description==='string'?input.description.slice(0,1000):'';const color=typeof input?.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(input.color)?input.color:'#a3e635';return db.prepare('INSERT INTO subjects(name,description,color) VALUES(?,?,?)').run(name,description,color)},
  updateSubject(input:any){const subjectId=id(input?.id);const name=text(input?.name,100);const description=typeof input?.description==='string'?input.description.slice(0,1000):'';const color=typeof input?.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(input.color)?input.color:'#a3e635';return db.prepare('UPDATE subjects SET name=?,description=?,color=? WHERE id=?').run(name,description,color,subjectId)},
  deleteSubject(input:any){return db.prepare('DELETE FROM subjects WHERE id=?').run(id(input?.id))},
  topics(input:any){return db.prepare('SELECT * FROM topics WHERE subject_id=? ORDER BY name').all(id(input?.subjectId))},
  createTopic(input:any){return db.prepare('INSERT INTO topics(subject_id,name) VALUES(?,?)').run(id(input?.subjectId),text(input?.name,100))},
  updateTopic(input:any){return db.prepare('UPDATE topics SET name=?,done=? WHERE id=?').run(text(input?.name,100),input?.done?1:0,id(input?.id))},
  deleteTopic(input:any){return db.prepare('DELETE FROM topics WHERE id=?').run(id(input?.id))},
  getTasks(){return db.prepare('SELECT t.*,x.name subject FROM tasks t LEFT JOIN subjects x ON x.id=t.subject_id ORDER BY done,due_date IS NULL,due_date,priority').all()},
  createTask(input:any){const title=text(input?.title,200);const description=typeof input?.description==='string'?input.description.slice(0,4000):'';const dueDate=input?.dueDate?text(input.dueDate,10):null;const subjectId=nullableId(input?.subjectId);const priority=['low','medium','high'].includes(input?.priority)?input.priority:'medium';return db.prepare('INSERT INTO tasks(title,description,due_date,subject_id,priority) VALUES(?,?,?,?,?)').run(title,description,dueDate,subjectId,priority)},
  updateTask(input:any){const title=text(input?.title,200);const description=typeof input?.description==='string'?input.description.slice(0,4000):'';const dueDate=input?.dueDate?text(input.dueDate,10):null;const subjectId=nullableId(input?.subjectId);const priority=['low','medium','high'].includes(input?.priority)?input.priority:'medium';return db.prepare('UPDATE tasks SET title=?,description=?,due_date=?,subject_id=?,priority=?,done=? WHERE id=?').run(title,description,dueDate,subjectId,priority,input?.done?1:0,id(input?.id))},
  toggleTask(input:any){return db.prepare('UPDATE tasks SET done=CASE done WHEN 0 THEN 1 ELSE 0 END WHERE id=?').run(id(input?.id))},
  deleteTask(input:any){return db.prepare('DELETE FROM tasks WHERE id=?').run(id(input?.id))},
  getSessions(){return db.prepare('SELECT s.*,x.name subject,x.color subject_color FROM sessions s LEFT JOIN subjects x ON x.id=s.subject_id ORDER BY started_at DESC').all()},
  createSession(input:any){const title=text(input?.title,200);const duration=minutes(input?.durationSeconds,1,28800);const subjectId=nullableId(input?.subjectId);const notes=typeof input?.notes==='string'?input.notes.slice(0,10000):'';const startedAt=text(input?.startedAt,40);const tx=db.transaction(()=>{const result=db.prepare('INSERT INTO sessions(subject_id,title,notes,started_at,duration_seconds) VALUES(?,?,?,?,?)').run(subjectId,title,notes,startedAt,duration);if(typeof input?.cloudUserId==='string'&&input.cloudUserId.length<=100)db.prepare('INSERT OR IGNORE INTO cloud_sync_queue(user_id,local_session_id) VALUES(?,?)').run(input.cloudUserId,result.lastInsertRowid);return result.lastInsertRowid});return{lastInsertRowid:tx()}},
  getSyncQueue(input:any){return db.prepare('SELECT q.local_session_id,s.started_at,s.duration_seconds FROM cloud_sync_queue q JOIN sessions s ON s.id=q.local_session_id WHERE q.user_id=? ORDER BY q.created_at').all(text(input?.userId,100))},
  completeSync(input:any){return db.prepare('DELETE FROM cloud_sync_queue WHERE user_id=? AND local_session_id=?').run(text(input?.userId,100),id(input?.sessionId))},
  createNote(input:any){return db.prepare('INSERT INTO notes(subject_id,title,body) VALUES(?,?,?)').run(nullableId(input?.subjectId),text(input?.title,200),typeof input?.body==='string'?input.body.slice(0,100000):'')},
  getNotes(){return db.prepare('SELECT n.*,s.name subject FROM notes n LEFT JOIN subjects s ON s.id=n.subject_id ORDER BY n.updated_at DESC').all()},
  updateNote(input:any){return db.prepare('UPDATE notes SET title=?,body=?,subject_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(text(input?.title,200),typeof input?.body==='string'?input.body.slice(0,100000):'',nullableId(input?.subjectId),id(input?.id))},
  deleteNote(input:any){return db.prepare('DELETE FROM notes WHERE id=?').run(id(input?.id))},
  getDecks(){return db.prepare('SELECT d.*,s.name subject,(SELECT COUNT(*) FROM cards c WHERE c.deck_id=d.id) card_count,(SELECT COUNT(*) FROM cards c WHERE c.deck_id=d.id AND c.due_at<=datetime(\'now\')) due_count FROM decks d LEFT JOIN subjects s ON s.id=d.subject_id ORDER BY d.name').all()},
  createDeck(input:any){return db.prepare('INSERT INTO decks(name,subject_id) VALUES(?,?)').run(text(input?.name,100),nullableId(input?.subjectId))},
  updateDeck(input:any){return db.prepare('UPDATE decks SET name=?,subject_id=? WHERE id=?').run(text(input?.name,100),nullableId(input?.subjectId),id(input?.id))},
  deleteDeck(input:any){return db.prepare('DELETE FROM decks WHERE id=?').run(id(input?.id))},
  getCards(input:any){const deckId=id(input?.deckId);return db.prepare('SELECT * FROM cards WHERE deck_id=? ORDER BY due_at,id').all(deckId)},
  createCard(input:any){return db.prepare('INSERT INTO cards(deck_id,front,back) VALUES(?,?,?)').run(id(input?.deckId),text(input?.front,10000),text(input?.back,10000))},
  updateCard(input:any){return db.prepare('UPDATE cards SET front=?,back=? WHERE id=?').run(text(input?.front,10000),text(input?.back,10000),id(input?.id))},
  reviewCard(input:any){const cardId=id(input?.id);const correct=Boolean(input?.correct);return db.prepare(`UPDATE cards SET repetitions=CASE WHEN ? THEN repetitions+1 ELSE 0 END, interval_days=CASE WHEN ? THEN CASE repetitions WHEN 0 THEN 1 WHEN 1 THEN 3 ELSE min(interval_days*2,365) END ELSE 0 END, due_at=datetime('now',CASE WHEN ? THEN '+' || CASE repetitions WHEN 0 THEN 1 WHEN 1 THEN 3 ELSE min(interval_days*2,365) END || ' days' ELSE '+10 minutes' END) WHERE id=?`).run(correct?1:0,correct?1:0,correct?1:0,cardId)},
  deleteCard(input:any){return db.prepare('DELETE FROM cards WHERE id=?').run(id(input?.id))},
  getPlans(){return db.prepare('SELECT p.*,s.name subject FROM study_plans p LEFT JOIN subjects s ON s.id=p.subject_id ORDER BY starts_at').all()},
  createPlan(input:any){const startsAt=text(input?.startsAt,40);const endsAt=text(input?.endsAt,40);if(Date.parse(endsAt)<=Date.parse(startsAt))throw new Error('End time must follow start time');return db.prepare('INSERT INTO study_plans(subject_id,title,kind,starts_at,ends_at,notes) VALUES(?,?,?,?,?,?)').run(nullableId(input?.subjectId),text(input?.title,200),input?.kind==='task'?'task':'study',startsAt,endsAt,typeof input?.notes==='string'?input.notes.slice(0,5000):'')},
  updatePlan(input:any){const startsAt=text(input?.startsAt,40);const endsAt=text(input?.endsAt,40);if(Date.parse(endsAt)<=Date.parse(startsAt))throw new Error('End time must follow start time');return db.prepare('UPDATE study_plans SET subject_id=?,title=?,kind=?,starts_at=?,ends_at=?,notes=? WHERE id=?').run(nullableId(input?.subjectId),text(input?.title,200),input?.kind==='task'?'task':'study',startsAt,endsAt,typeof input?.notes==='string'?input.notes.slice(0,5000):'',id(input?.id))},
  deletePlan(input:any){return db.prepare('DELETE FROM study_plans WHERE id=?').run(id(input?.id))},
  getFocusTemplates(){return db.prepare('SELECT value FROM settings WHERE key=\'focus_templates\'').get() as {value:string}|undefined??'[]'},
  setFocusTemplates(input:any){const value=JSON.stringify(input?.templates??[]);if(value.length>200000)throw new Error('Template collection is too large');return db.prepare('INSERT INTO settings(key,value) VALUES(\'focus_templates\',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(value)},
  getTimerState(){return (db.prepare('SELECT value FROM settings WHERE key=\'timer_state\'').get() as {value:string}|undefined)?.value??null},
  setTimerState(input:any){const value=JSON.stringify(input?.state??null);if(value.length>10000)throw new Error('Invalid timer state');return db.prepare('INSERT INTO settings(key,value) VALUES(\'timer_state\',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(value)},
  backup(){return db.backup}
};
export function backup(target: string) { return db.backup(target); }
