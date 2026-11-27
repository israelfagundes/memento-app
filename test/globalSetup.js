// Fuso fixo para os testes de data (Review Focus 1: meia-noite local vs UTC).
module.exports = async () => {
  process.env.TZ = 'America/Sao_Paulo';
};
