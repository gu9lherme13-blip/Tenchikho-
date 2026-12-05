// O site não usa botão de login/conexão da conta Discord.
// O CTA principal apenas encaminha para o convite oficial do bot.
(() => {
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const label = (button.innerText || '').trim().toLowerCase();
    if (label.includes('convidar o bot discord') || label === 'adicionar ao discord') {
      event.preventDefault();
      event.stopImmediatePropagation();
      window.location.assign('/invite');
    }
  }, true);
})();
