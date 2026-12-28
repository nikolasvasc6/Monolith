// Versão de cada módulo de js/ no mapa de importação do index.html.
// Rodar depois de mudar qualquer arquivo de js/: node scripts/versoes.cjs
//
// O GitHub Pages manda o navegador guardar cada arquivo por 10 minutos. Sem versão no
// endereço, app.js novo se juntava a módulo antigo e o app não abria, nem recarregando.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const raiz = path.resolve(__dirname, '..');
const MAPA = /(<script type="importmap">)[\s\S]*?(<\/script>)/;

function modulos(pasta = 'js') {
  return fs.readdirSync(path.join(raiz, pasta), { withFileTypes: true })
    .flatMap((f) => (f.isDirectory() ? modulos(`${pasta}/${f.name}`) : f.name.endsWith('.js') ? [`${pasta}/${f.name}`] : []))
    .sort();
}

// Sem \r: o mesmo arquivo tem fim de linha diferente no Windows e no CI
const versao = (arquivo) => createHash('sha1').update(fs.readFileSync(path.join(raiz, arquivo), 'utf8').replace(/\r/g, '')).digest('hex').slice(0, 8);

/** O index.html com as versões em dia (fim de linha \n). */
function comVersoes(html) {
  if (!MAPA.test(html)) throw new Error('O index.html está sem o mapa de importação');
  const linhas = modulos().map((m) => `    "./${m}": "./${m}?v=${versao(m)}"`).join(',\n');
  return html.replace(/\r/g, '').replace(MAPA, `$1\n  { "imports": {\n${linhas}\n  } }\n  $2`);
}

module.exports = { comVersoes };

if (require.main === module) {
  const arquivo = path.join(raiz, 'index.html');
  const atual = fs.readFileSync(arquivo, 'utf8');
  const novo = comVersoes(atual);
  fs.writeFileSync(arquivo, atual.includes('\r\n') ? novo.replace(/\n/g, '\r\n') : novo);
  console.log(novo === atual.replace(/\r/g, '') ? 'Versões já estavam em dia.' : 'Versões atualizadas no index.html.');
}
