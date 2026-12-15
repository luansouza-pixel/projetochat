const campo = document.getElementById('servidor');
const erro = document.getElementById('erro');

window.futurechatDesktop.obterServidor().then((atual) => {
  campo.value = atual || '';
});

document.getElementById('form').onsubmit = async (evento) => {
  evento.preventDefault();
  erro.textContent = '';
  let valor = campo.value.trim();
  if (valor && !/^https?:\/\//i.test(valor)) valor = `http://${valor}`;
  try {
    await window.futurechatDesktop.salvarServidor(valor);
  } catch (e) {
    erro.textContent = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') || 'Endereço inválido';
  }
};
