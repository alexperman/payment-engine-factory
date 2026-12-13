import { startServer } from "./http.js";
const app=await startServer();
console.log(`Simulation ready on port ${app.server.address().port}`);
for(const signal of ["SIGINT","SIGTERM"]) process.on(signal,async()=>{await app.close();process.exit(0);});
