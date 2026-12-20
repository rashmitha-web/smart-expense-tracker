import 'dotenv/config';
import { app } from './app.js';
import { backup, logLine } from './ops.js';

const port = process.env.PORT || 4000;
app.listen(port, () => {
  console.log(`Smart Expense Tracker: http://localhost:${port}`);
  logLine('server started');
});
const run = () => backup().catch((e) => logLine(`backup failed: ${e.message}`));
run();
setInterval(run, 24 * 60 * 60 * 1000);
setInterval(() => logLine(`alive, up ${Math.round(process.uptime() / 60)} min`), 60 * 60 * 1000);
