module.exports = {
  apps: [
    {
      name: 'mcp-gateway',
      cwd: __dirname + '/api',
      script: 'dist/main.js',
      node_args: '--env-file-if-exists=' + __dirname + '/.env.prod',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '300M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
