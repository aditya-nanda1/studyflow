import { app, BrowserWindow, ipcMain, dialog, Notification, shell, Menu } from 'electron';
import { join, resolve } from 'node:path';
import { openDatabase, repository, backup } from './db';
import { z } from 'zod';
import { autoUpdater } from 'electron-updater';

let mainWindow: BrowserWindow | null = null;
let pendingAuthUrl = '';
type UpdateState={status:'checking'|'available'|'not-available'|'downloading'|'downloaded'|'error';version?:string;percent?:number;message?:string};
function sendUpdateState(state:UpdateState){if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('studyflow:update-status',state)}
autoUpdater.autoDownload=true;
autoUpdater.autoInstallOnAppQuit=true;
autoUpdater.on('checking-for-update',()=>sendUpdateState({status:'checking'}));
autoUpdater.on('update-available',info=>{sendUpdateState({status:'available',version:info.version});if(Notification.isSupported())new Notification({title:'StudyFlow update available',body:`Version ${info.version} is downloading.`}).show()});
autoUpdater.on('update-not-available',info=>sendUpdateState({status:'not-available',version:info.version}));
autoUpdater.on('download-progress',progress=>sendUpdateState({status:'downloading',percent:Math.round(progress.percent)}));
autoUpdater.on('update-downloaded',info=>{sendUpdateState({status:'downloaded',version:info.version});if(mainWindow&&!mainWindow.isDestroyed())void dialog.showMessageBox(mainWindow,{type:'info',title:'StudyFlow update ready',message:`StudyFlow ${info.version} is ready to install.`,detail:'Restart the app now to finish updating.',buttons:['Restart now','Later'],defaultId:0,cancelId:1}).then(({response})=>{if(response===0)autoUpdater.quitAndInstall()})});
autoUpdater.on('error',error=>{sendUpdateState({status:'error',message:error.message});console.warn('StudyFlow update check failed:',error.message)});
const empty=z.undefined();
const positive=z.number().int().positive();
const idInput=z.object({id:positive}).strict();
const taskInput=z.object({id:positive.optional(),title:z.string().min(1).max(200),description:z.string().max(4000).optional(),dueDate:z.string().max(10).nullable().optional(),subjectId:positive.nullable().optional(),priority:z.enum(['low','medium','high']).optional(),done:z.boolean().optional()}).strict();
const noteInput=z.object({id:positive.optional(),title:z.string().min(1).max(200),body:z.string().max(100000).optional(),subjectId:positive.nullable().optional()}).strict();
const deckInput=z.object({id:positive.optional(),name:z.string().min(1).max(100),subjectId:positive.nullable().optional()}).strict();
const planInput=z.object({id:positive.optional(),subjectId:positive.nullable().optional(),title:z.string().min(1).max(200),kind:z.enum(['study','task']).optional(),startsAt:z.string().min(1).max(40),endsAt:z.string().min(1).max(40),notes:z.string().max(5000).optional()}).strict();
const operations:Record<string,{schema:z.ZodTypeAny;run:(input:any)=>unknown}>={
 'home:load':{schema:empty,run:()=>repository.home()},
 'subjects:list':{schema:empty,run:()=>repository.getSubjects()},
 'subjects:create':{schema:z.object({name:z.string().min(1).max(100),description:z.string().max(1000).optional(),color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()}).strict(),run:repository.createSubject},
 'subjects:update':{schema:z.object({id:positive,name:z.string().min(1).max(100),description:z.string().max(1000).optional(),color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()}).strict(),run:repository.updateSubject},
 'subjects:delete':{schema:idInput,run:repository.deleteSubject},
 'topics:list':{schema:z.object({subjectId:positive}).strict(),run:repository.topics},
 'topics:create':{schema:z.object({subjectId:positive,name:z.string().min(1).max(100)}).strict(),run:repository.createTopic},
 'topics:update':{schema:z.object({id:positive,name:z.string().min(1).max(100),done:z.boolean()}).strict(),run:repository.updateTopic},
 'topics:delete':{schema:idInput,run:repository.deleteTopic},
 'tasks:list':{schema:empty,run:()=>repository.getTasks()},'tasks:create':{schema:taskInput.omit({id:true,done:true}),run:repository.createTask},'tasks:update':{schema:taskInput.extend({id:positive}),run:repository.updateTask},'tasks:toggle':{schema:idInput,run:repository.toggleTask},'tasks:delete':{schema:idInput,run:repository.deleteTask},
 'sessions:list':{schema:empty,run:()=>repository.getSessions()},
 'sessions:create':{schema:z.object({title:z.string().min(1).max(200),durationSeconds:z.number().int().min(1).max(28800),subjectId:positive.nullable().optional(),notes:z.string().max(10000).optional(),startedAt:z.string().min(1).max(40),cloudUserId:z.string().max(100).optional()}).strict(),run:repository.createSession},
 'sync:pending':{schema:z.object({userId:z.string().min(1).max(100)}).strict(),run:repository.getSyncQueue},'sync:complete':{schema:z.object({userId:z.string().min(1).max(100),sessionId:positive}).strict(),run:repository.completeSync},
 'notes:list':{schema:empty,run:()=>repository.getNotes()},'notes:create':{schema:noteInput.omit({id:true}),run:repository.createNote},'notes:update':{schema:noteInput.extend({id:positive}),run:repository.updateNote},'notes:delete':{schema:idInput,run:repository.deleteNote},
 'decks:list':{schema:empty,run:()=>repository.getDecks()},'decks:create':{schema:deckInput.omit({id:true}),run:repository.createDeck},'decks:update':{schema:deckInput.extend({id:positive}),run:repository.updateDeck},'decks:delete':{schema:idInput,run:repository.deleteDeck},
 'cards:list':{schema:z.object({deckId:positive}).strict(),run:repository.getCards},'cards:create':{schema:z.object({deckId:positive,front:z.string().min(1).max(10000),back:z.string().min(1).max(10000)}).strict(),run:repository.createCard},'cards:update':{schema:z.object({id:positive,front:z.string().min(1).max(10000),back:z.string().min(1).max(10000)}).strict(),run:repository.updateCard},'cards:review':{schema:z.object({id:positive,correct:z.boolean()}).strict(),run:repository.reviewCard},'cards:delete':{schema:idInput,run:repository.deleteCard},
 'plans:list':{schema:empty,run:()=>repository.getPlans()},'plans:create':{schema:planInput.omit({id:true}),run:repository.createPlan},'plans:update':{schema:planInput.extend({id:positive}),run:repository.updatePlan},'plans:delete':{schema:idInput,run:repository.deletePlan},
 'focus-templates:get':{schema:empty,run:()=>repository.getFocusTemplates()},'focus-templates:save':{schema:z.object({templates:z.array(z.unknown()).max(200)}).strict(),run:repository.setFocusTemplates},'timer-state:get':{schema:empty,run:()=>repository.getTimerState()},'timer-state:save':{schema:z.object({state:z.unknown()}).strict(),run:repository.setTimerState}
};
function assertTrusted(event:Electron.IpcMainInvokeEvent|Electron.IpcMainEvent){if(!mainWindow||event.sender!==mainWindow.webContents||event.senderFrame!==event.sender.mainFrame)throw new Error('Untrusted renderer');const url=new URL(event.senderFrame.url);const dev=process.env.VITE_DEV_SERVER_URL;if(dev){if(url.origin!==new URL(dev).origin)throw new Error('Unexpected renderer origin')}else if(url.protocol!=='file:'||!url.pathname.toLowerCase().endsWith('/dist/index.html'))throw new Error('Unexpected renderer origin')}
function deliverAuthUrl(value:string){if(!value.startsWith('studyflow://auth/'))return;pendingAuthUrl=value;if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('studyflow:auth-url',value)}
function createWindow(){Menu.setApplicationMenu(null);const win=new BrowserWindow({width:1320,height:860,minWidth:980,minHeight:650,backgroundColor:'#101113',title:'StudyFlow',icon:join(__dirname,'../assets/studyflow.png'),frame:false,autoHideMenuBar:true,webPreferences:{preload:join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});win.setMenuBarVisibility(false);mainWindow=win;const report=()=>{if(!win.isDestroyed())win.webContents.send('studyflow:window-state',win.isMaximized())};win.on('maximize',report);win.on('unmaximize',report);if(process.env.VITE_DEV_SERVER_URL)void win.loadURL(process.env.VITE_DEV_SERVER_URL);else void win.loadFile(join(__dirname,'../dist/index.html'));win.webContents.setWindowOpenHandler(({url})=>{if(url.startsWith('https://'))void shell.openExternal(url);return{action:'deny'}});win.on('closed',()=>{if(mainWindow===win)mainWindow=null})}
const hasInstanceLock=app.requestSingleInstanceLock();
if(!hasInstanceLock)app.quit();else{
 app.on('second-instance',(_event,argv)=>{deliverAuthUrl(argv.find(v=>v.startsWith('studyflow://'))||'');if(mainWindow?.isMinimized())mainWindow.restore();mainWindow?.show();mainWindow?.focus()});
 app.on('open-url',(event,url)=>{event.preventDefault();deliverAuthUrl(url)});
 app.whenReady().then(()=>{const devArgs=process.defaultApp&&process.argv[1]?[resolve(process.argv[1])]:[];app.setAsDefaultProtocolClient('studyflow',process.execPath,devArgs);openDatabase();createWindow();if(app.isPackaged)setTimeout(()=>void autoUpdater.checkForUpdates().catch(error=>console.warn('StudyFlow update check failed:',error.message)),12000);deliverAuthUrl(process.argv.find(v=>v.startsWith('studyflow://'))||'');app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)createWindow()})});
}
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
for(const[channel,operation]of Object.entries(operations))ipcMain.handle(channel,(event,input)=>{assertTrusted(event);return operation.run(operation.schema.parse(input))});
ipcMain.handle('db:backup',async event=>{assertTrusted(event);const{filePath}=await dialog.showSaveDialog({defaultPath:'studyflow-backup.sqlite',filters:[{name:'SQLite database',extensions:['sqlite']}]});if(!filePath)return false;await backup(filePath);return true});
ipcMain.handle('auth:consume-url',event=>{assertTrusted(event);const value=pendingAuthUrl;pendingAuthUrl='';return value});
ipcMain.handle('updates:check',async event=>{assertTrusted(event);if(!app.isPackaged)return{status:'dev'};try{await autoUpdater.checkForUpdates();return{status:'checking'}}catch(error){const message=error instanceof Error?error.message:'Could not check for updates';sendUpdateState({status:'error',message});return{status:'error',message}}});
ipcMain.on('notify',(event,input)=>{try{assertTrusted(event);const data=z.object({title:z.string().min(1).max(100),body:z.string().max(300)}).strict().parse(input);if(Notification.isSupported())new Notification(data).show()}catch(error){console.error('Rejected notification IPC',error)}});
ipcMain.on('window:control',(event,input)=>{try{assertTrusted(event);const action=z.enum(['minimize','toggle-maximize','close']).parse(input);if(action==='minimize')mainWindow?.minimize();else if(action==='toggle-maximize')mainWindow?.isMaximized()?mainWindow.unmaximize():mainWindow?.maximize();else mainWindow?.close()}catch(error){console.error('Rejected window IPC',error)}});
