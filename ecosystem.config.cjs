module.exports = {
  apps: [{
    name: 'image-target-ar', script: './server.js', cwd: __dirname,
    instances: 1, exec_mode: 'fork', autorestart: true, watch: false,
    max_memory_restart: '750M', kill_timeout: 12000, listen_timeout: 10000,
    env: {
      NODE_ENV: 'production', HOST: '0.0.0.0', PORT: 3000, STORAGE_DIR: './storage',
      SSL_KEY_PATH: '/root/cert/privateKey.pem',
      SSL_CERT_PATH: '/root/cert/fullchain.pem',
    },
    out_file: './logs/app-out.log', error_file: './logs/app-error.log', merge_logs: true, time: true,
  }],
};
