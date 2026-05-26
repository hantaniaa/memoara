# Memoara Deployment Guideline
**"Perjalanan Menuju Memori Nusantara."**

Dokumen ini berisi panduan konfigurasi dan deployment untuk project Memoara pada server Ubuntu 24.04 menggunakan aaPanel.

---

## 1. Nginx Server Block Configuration
Konfigurasi ini ditempatkan pada bagian **Website > Configuration > Config** di aaPanel untuk domain `memoara.stei.cloud`.

```nginx
server {
    listen 80;
    server_name memoara.stei.cloud;
    root /www/wwwroot/memoara-frontend;
    index index.html;

    # Branding header
    add_header X-Project-Name "Memoara";
    add_header X-Tagline "Perjalanan Menuju Memori Nusantara";

    # Frontend SPA Fallback
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Backend API Proxy
    location /api/ {
        proxy_pass http://localhost:3000/api/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Security & Logs
    access_log /www/wwwlogs/memoara.stei.cloud.log;
    error_log /www/wwwlogs/memoara.stei.cloud.error.log;
}
```

---

## 2. PM2 Ecosystem Configuration
Buat file `ecosystem.config.js` di direktori `/www/wwwroot/memoara-backend`.

```javascript
module.exports = {
  apps: [
    {
      name: 'memoara-backend',
      script: 'server.js',
      cwd: '/www/wwwroot/memoara-backend',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 3000
      }
    }
  ]
};
```

---

## 3. First Deployment Bash Commands
Jalankan perintah ini di terminal server untuk inisialisasi project.

```bash
# 1. Masuk ke direktori backend
cd /www/wwwroot/memoara-backend

# 2. Install dependencies
npm install

# 3. Setup Environment
# Pastikan file .env sudah dikonfigurasi (lihat section 6)
touch .env

# 4. Import Database
# Ganti [password] dengan password root MySQL Anda
mysql -u root -p memoara < db/init.sql

# 5. Start Application dengan PM2
pm2 start ecosystem.config.js

# 6. Save PM2 list & Setup Startup
pm2 save
pm2 startup

# 7. Reload Nginx
nginx -s reload
```

---

## 4. Redeployment Commands
Gunakan perintah ini saat melakukan update code.

```bash
# Masuk ke direktori backend
cd /www/wwwroot/memoara-backend

# Update dependencies jika ada perubahan package.json
npm install

# Restart aplikasi
pm2 restart memoara-backend
```

---

## 5. Health Check Commands
Pastikan semua layanan berjalan normal.

```bash
# Cek status proses Node.js
pm2 list

# Test API Backend secara langsung
curl localhost:3000/api/stories

# Test API melalui Nginx Proxy
curl localhost:80/api/stories

# Test koneksi MySQL (Check if database exists)
mysql -u root -p -e "SHOW DATABASES LIKE 'memoara';"
```

---

## 6. Suggested .env File
Simpan di `/www/wwwroot/memoara-backend/.env`.

```env
PORT=3000
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=yourpassword
DB_NAME=memoara
```

---
*Dokumen ini dibuat untuk standar deployment Memoara — Memori Nusantara.*
