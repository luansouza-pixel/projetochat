const parametros = new URLSearchParams(location.search);
document.getElementById('servidor').textContent = `${parametros.get('servidor') || ''}  (${parametros.get('erro') || 'sem resposta'})`;
document.getElementById('tentar').onclick = () => window.futurechatDesktop.tentarNovamente();
document.getElementById('configurar').onclick = () => window.futurechatDesktop.abrirConfiguracao();

// tenta reconectar sozinho a cada 15 segundos
setInterval(() => window.futurechatDesktop.tentarNovamente(), 15000);
