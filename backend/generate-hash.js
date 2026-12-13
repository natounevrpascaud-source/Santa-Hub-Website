const bcrypt = require('bcryptjs');
const readline = require('readline');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

rl.question('Entre ton nouveau mot de passe : ', async (password) => {
  const hash = await bcrypt.hash(password, 12);
  console.log('\nTon hash bcrypt :\n' + hash);
  rl.close();
});
