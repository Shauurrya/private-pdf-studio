import { execSync } from 'child_process';

process.env.NEXT_OUTPUT = 'export';
try {
  execSync('npx next build', { stdio: 'inherit', env: process.env });
} catch (error) {
  process.exit(error.status || 1);
}
