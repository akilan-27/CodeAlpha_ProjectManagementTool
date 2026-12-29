import { createApp } from './app.js';
const { server, io } = createApp();
const host = process.env.HOST || '127.0.0.1';
server.listen(Number(process.env.PORT || 3103), host, () => {
  console.log(`Waypoint running at http://${host}:${server.address().port}`);
});
process.once('SIGINT', () => io.close());
process.once('SIGTERM', () => io.close());
