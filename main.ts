import { db } from './src/db';
import { runAutoMatching } from './src/runAutoMatching';

async function main() {
  const { eligible, matched } = await runAutoMatching('900997767');
  console.log(`Matched ${matched} of ${eligible} eligible transactions`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.end());
