import server from './index.js';
const port = Number(process.env.PORT) || 3001;
server.listen(port, () => console.log(`Eco Cleaners local server listening on ${port}`));
