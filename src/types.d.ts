export {};
type StudyflowOperation=(input:any)=>Promise<any>;
declare global { interface Window { studyflow: {
 home:()=>Promise<any>; backup:()=>Promise<boolean>; consumeAuthUrl:()=>Promise<string>; notify(title:string,body:string):void; onAuthUrl(callback:(url:string)=>void):()=>void; window:{control:(action:'minimize'|'toggle-maximize'|'close')=>void;onMaximized:(callback:(maximized:boolean)=>void)=>()=>void};
 subjects:{list:()=>Promise<any[]>;create:StudyflowOperation;update:StudyflowOperation;delete:(id:number)=>Promise<any>;topics:(subjectId:number)=>Promise<any[]>;createTopic:StudyflowOperation;updateTopic:StudyflowOperation;deleteTopic:(id:number)=>Promise<any>};
 tasks:{list:()=>Promise<any[]>;create:StudyflowOperation;update:StudyflowOperation;toggle:(id:number)=>Promise<any>;delete:(id:number)=>Promise<any>};
 sessions:{list:()=>Promise<any[]>;create:StudyflowOperation};sync:{pending:(userId:string)=>Promise<any[]>;complete:(userId:string,sessionId:number)=>Promise<any>};
 notes:{list:()=>Promise<any[]>;create:StudyflowOperation;update:StudyflowOperation;delete:(id:number)=>Promise<any>};
 decks:{list:()=>Promise<any[]>;create:StudyflowOperation;update:StudyflowOperation;delete:(id:number)=>Promise<any>};
 cards:{list:(deckId:number)=>Promise<any[]>;create:StudyflowOperation;update:StudyflowOperation;review:(id:number,correct:boolean)=>Promise<any>;delete:(id:number)=>Promise<any>};
 plans:{list:()=>Promise<any[]>;create:StudyflowOperation;update:StudyflowOperation;delete:(id:number)=>Promise<any>};
  focusTemplates:{get:()=>Promise<string>;save:(templates:unknown[])=>Promise<any>};timerState:{get:()=>Promise<string|null>;save:(state:unknown)=>Promise<any>};updates:{check:()=>Promise<{status:string;message?:string}>;onStatus:(callback:(state:{status:string;version?:string;percent?:number;message?:string})=>void)=>()=>void};
 } } }
