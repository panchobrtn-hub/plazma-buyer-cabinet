import { createServer } from 'node:http';
import { build } from './build.mjs';
import api from '../backend/api.cjs';

function readPort(args) {
  let value = process.env.PORT ?? '4173';
  if (args.length === 2 && args[0] === '--port') value = args[1];
  else if (args.length === 1) value = args[0].replace(/^--port=/, '');
  else if (args.length) throw new Error('Пример запуска — npm start -- --port 4174');
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error('Укажите порт от 1 до 65535');
  }
  return Number(value);
}

try {
  const port = readPort(process.argv.slice(2));
  const files = build();
  const backend = api.mount();
  const server = createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      return backend.handleApi(req,res,new URL(req.url,'http://localhost'),{key:{id:'local-demo',open:true}});
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end('Метод недоступен');
    }
    // Только проверенные файлы сборки. Адрес из запроса не попадает в файловую систему.
    const path = req.url.split('?', 1)[0];
    const file = files.get(path === '/' ? 'index.html' : path.slice(1));
    if (!path.startsWith('/') || !file) {
      res.writeHead(404);
      return res.end('Страница не найдена');
    }
    res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.body.length });
    res.end(req.method === 'HEAD' ? undefined : file.body);
  });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `Порт ${port} уже занят.` : 'Не удалось запустить сервер.');
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => console.log(`Кабинет доступен по адресу http://127.0.0.1:${port}/`));
} catch (error) {
  console.error('Ошибка запуска.', error.message);
  process.exitCode = 1;
}
