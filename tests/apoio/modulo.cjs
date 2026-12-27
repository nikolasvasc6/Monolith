// Carrega um módulo puro de js/ (e o que ele importa) sem depender de package.json.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

module.exports = async function carregarModulo(nome) {
  const modulos = new Map();
  const carregar = (arquivo) => {
    if (!modulos.has(arquivo)) modulos.set(arquivo, new vm.SourceTextModule(fs.readFileSync(arquivo, 'utf8'), { identifier: arquivo }));
    return modulos.get(arquivo);
  };
  const m = carregar(path.resolve(__dirname, '..', '..', 'js', nome));
  await m.link((alvo, origem) => carregar(path.resolve(path.dirname(origem.identifier), alvo)));
  await m.evaluate();
  return m.namespace;
};
