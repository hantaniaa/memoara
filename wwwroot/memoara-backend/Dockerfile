# Gunakan image Node.js berbasis Alpine yang sangat ringan
FROM node:18-alpine

# Set working directory langsung ke folder backend
WORKDIR /app/memoara-backend

# Salin package.json dan package-lock.json untuk instalasi dependensi terlebih dahulu
COPY memoara-backend/package*.json ./

# Instal dependensi
RUN npm install --omit=dev

# Salin seluruh isi folder backend saja
COPY memoara-backend/ ./

# Ekspos port default Express
EXPOSE 3000

# Jalankan server
CMD ["npm", "start"]
