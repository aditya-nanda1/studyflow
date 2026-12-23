import { contextBridge, ipcRenderer } from 'electron';

const call=(channel:string,input?:unknown)=>ipcRenderer.invoke(channel,input);
contextBridge.exposeInMainWorld('studyflow', {
  home:()=>call('home:load'),
  subjects:{list:()=>call('subjects:list'),create:(input:unknown)=>call('subjects:create',input),update:(input:unknown)=>call('subjects:update',input),delete:(id:number)=>call('subjects:delete',{id}),topics:(subjectId:number)=>call('topics:list',{subjectId}),createTopic:(input:unknown)=>call('topics:create',input),updateTopic:(input:unknown)=>call('topics:update',input),deleteTopic:(id:number)=>call('topics:delete',{id})},
  tasks:{list:()=>call('tasks:list'),create:(input:unknown)=>call('tasks:create',input),update:(input:unknown)=>call('tasks:update',input),toggle:(id:number)=>call('tasks:toggle',{id}),delete:(id:number)=>call('tasks:delete',{id})},
  sessions:{list:()=>call('sessions:list'),create:(input:unknown)=>call('sessions:create',input)},
  sync:{pending:(userId:string)=>call('sync:pending',{userId}),complete:(userId:string,sessionId:number)=>call('sync:complete',{userId,sessionId})},
  notes:{list:()=>call('notes:list'),create:(input:unknown)=>call('notes:create',input),update:(input:unknown)=>call('notes:update',input),delete:(id:number)=>call('notes:delete',{id})},
  decks:{list:()=>call('decks:list'),create:(input:unknown)=>call('decks:create',input),update:(input:unknown)=>call('decks:update',input),delete:(id:number)=>call('decks:delete',{id})},
  cards:{list:(deckId:number)=>call('cards:list',{deckId}),create:(input:unknown)=>call('cards:create',input),update:(input:unknown)=>call('cards:update',input),review:(id:number,correct:boolean)=>call('cards:review',{id,correct}),delete:(id:number)=>call('cards:delete',{id})},
  plans:{list:()=>call('plans:list'),create:(input:unknown)=>call('plans:create',input),update:(input:unknown)=>call('plans:update',input),delete:(id:number)=>call('plans:delete',{id})},
  focusTemplates:{get:()=>call('focus-templates:get'),save:(templates:unknown[])=>call('focus-templates:save',{templates})},
  timerState:{get:()=>call('timer-state:get'),save:(state:unknown)=>call('timer-state:save',{state})},
  updates:{check:()=>call('updates:check'),onStatus:(callback:(state:{status:string;version?:string;percent?:number;message?:string})=>void)=>{const listener=(_event:Electron.IpcRendererEvent,state:{status:string;version?:string;percent?:number;message?:string})=>callback(state);ipcRenderer.on('studyflow:update-status',listener);return()=>ipcRenderer.removeListener('studyflow:update-status',listener)}},
  backup:()=>call('db:backup'),consumeAuthUrl:()=>call('auth:consume-url'),
  notify:(title:string,body:string)=>ipcRenderer.send('notify',{title,body}),
  window:{control:(action:'minimize'|'toggle-maximize'|'close')=>ipcRenderer.send('window:control',action),onMaximized:(callback:(maximized:boolean)=>void)=>{const listener=(_event:Electron.IpcRendererEvent,value:boolean)=>callback(value);ipcRenderer.on('studyflow:window-state',listener);return()=>ipcRenderer.removeListener('studyflow:window-state',listener)}},
  onAuthUrl:(callback:(url:string)=>void)=>{const listener=(_event:Electron.IpcRendererEvent,url:string)=>callback(url);ipcRenderer.on('studyflow:auth-url',listener);return()=>ipcRenderer.removeListener('studyflow:auth-url',listener)}
});
