import { startRuntime } from './app.js';
const app=await startRuntime();console.log(`Simulated runtime listening on ${app.server.address().port}`);
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,async()=>{await app.close();process.exit(0)});
