'use strict';
// Read-only export from the local databases. Does not stop services or delete data.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {parse} = require('dotenv');
const root = path.resolve(__dirname, '../..');
const identifier = /^[a-z_][a-z0-9_]{0,62}$/;

function run(program, args) {
  const result = spawnSync(program, args, {cwd:root, encoding:'utf8', maxBuffer:16 * 1024 * 1024});
  // Never include child output in an exception: it could contain a credential.
  if (result.error || result.status !== 0) throw Error('Falló ' + program + ' (' + args[0] + '); respaldo incompleto, no importar.');
  return result.stdout;
}
function compose(...args) { return run('docker', ['compose', '--env-file', '.env', '-f', 'compose.yaml', ...args]); }
function filesIn(folder, prefix='') {
  return fs.readdirSync(folder,{withFileTypes:true}).flatMap(entry => {
    const relative = prefix + entry.name;
    if (entry.isSymbolicLink()) throw Error('No se admiten enlaces simbólicos en el respaldo.');
    return entry.isDirectory() ? filesIn(path.join(folder,entry.name),relative+'/') : [relative];
  });
}
function main() {
  const env = parse(fs.readFileSync(path.join(root,'.env'),'utf8'));
  const serverEnv = path.join(root,'.env.azure');
  if (!fs.existsSync(serverEnv)) throw Error('Prepara primero .env.azure.');
  const parsedServer = parse(fs.readFileSync(serverEnv,'utf8'));
  if (parsedServer.COMPOSE_PROJECT_NAME !== 'saborfusion-azure') throw Error('Entorno de destino inválido.');
  for (const key of ['PERSONAL_CREDENTIAL_KEY','TABLE_QR_STORAGE_KEY']) {
    if (!env[key] || env[key] !== parsedServer[key]) throw Error('No coincide la clave privada: ' + key);
  }
  const tag = new Date().toISOString().replace(/[:.]/g,'-');
  const folder = path.join(root,'backups','azure-' + tag);
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const databases = [];
  for (const service of ['MENU','TABLE','ORDER','KITCHEN','NOTIFICATION','CASHIER','PERSONAL']) {
    const name = env[service + '_DB_NAME'] || 'saborfusion_' + service.toLowerCase();
    if (!identifier.test(name) || !identifier.test(env.POSTGRES_USER || '')) throw Error('Identificador PostgreSQL inválido.');
    const filename = service.toLowerCase() + '.dump';
    const temporary = '/tmp/saborfusion-azure-' + crypto.randomUUID() + '.dump';
    compose('exec','-T','postgres','pg_dump','-U',env.POSTGRES_USER,'-d',name,'-Fc','-f',temporary);
    compose('cp','postgres:' + temporary,path.join(folder,filename));
    if (fs.statSync(path.join(folder,filename)).size < 100) throw Error('Respaldo vacío: ' + service);
    databases.push({service,database:name,file:filename});
    console.log(service + ': respaldo creado.');
  }
  compose('cp','api-gateway:/workspace/data/menu-images',path.join(folder,'menu-images'));
  fs.copyFileSync(serverEnv,path.join(folder,'.env.azure'),fs.constants.COPYFILE_EXCL);

  // Git supplies the source list; ignored secrets, data and dependencies stay out.
  const tracked = run('git',['-c','safe.directory='+root.replace(/\\/g,'/'),'ls-files','--cached','--others','--exclude-standard','-z']);
  const sourceFiles = [...new Set(tracked.split('\0').filter(Boolean))].filter(file => {
    const normalized=file.replace(/\\/g,'/');
    return !/(^|\/)(\.git|node_modules|backups|data|\.cache|qr-exports)(\/|$)/.test(normalized)
      && !/(^|\/)\.env(?:\..*)?$/.test(normalized)
      && !/\.(?:pem|key|pfx|p12|dump)$/i.test(normalized);
  });
  for (const required of ['compose.yaml','compose.azure.yaml','infrastructure/azure/Dockerfile']) {
    if (!sourceFiles.includes(required)) throw Error('Falta un archivo de despliegue: '+required);
  }
  // Windows bsdtar mishandles -T in some installations; explicit arguments also
  // preserve Unicode filenames. Refuse an oversized Windows command line.
  if (process.platform === 'win32' && sourceFiles.join(' ').length > 28000) {
    throw Error('Lista de fuentes demasiado larga para tar de Windows.');
  }
  run('tar',['-czf',path.join(folder,'source.tar.gz'),'--',...sourceFiles]);
  const checksums = {};
  for (const file of filesIn(folder)) checksums[file]=crypto.createHash('sha256').update(fs.readFileSync(path.join(folder,file))).digest('hex');
  const manifest = {createdAt:new Date().toISOString(),hostname:parsedServer.PUBLIC_HOST,databases,checksums,
    consistency:'Each database has its own consistent snapshot. Stop customer/staff activity before the final cutover export.',
    excludes:['Redis sessions','RabbitMQ queues','Ollama model cache'],status:'ready'};
  fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log('Paquete privado listo: ' + folder);
  console.log('Contiene datos y secretos. Transferir solo por SSH; no subir a GitHub ni compartir en el chat.');
}
try { main(); } catch (error) { console.error(error.message); process.exitCode=1; }
