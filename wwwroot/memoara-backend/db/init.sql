CREATE DATABASE IF NOT EXISTS memoara;
USE memoara;

-- =========================================================================
-- 1. DATABASE SCHEMA DEFINITION
-- =========================================================================

-- Users Table
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('superadmin', 'guide', 'tourist') NOT NULL,
  status ENUM('pending', 'approved', 'rejected') DEFAULT 'approved',
  session_token VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Stories Table
CREATE TABLE IF NOT EXISTS stories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  guide_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  slug VARCHAR(255) NOT NULL UNIQUE,
  era VARCHAR(100) NOT NULL,
  region VARCHAR(255) NOT NULL,
  synopsis TEXT NOT NULL,
  estimated_duration VARCHAR(100) NOT NULL,
  cover_image VARCHAR(255) DEFAULT NULL,
  price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (guide_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Timelines Table (3 Travel Sessions per Story)
CREATE TABLE IF NOT EXISTS timelines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  story_id INT NOT NULL,
  session_number INT NOT NULL,
  visit_time TIME NOT NULL,
  destination_name VARCHAR(255) NOT NULL,
  historical_year VARCHAR(50) DEFAULT NULL,
  activity_title VARCHAR(255) NOT NULL,
  activity_description TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
);

-- Schedules Table (Guide Availability Date Slots)
CREATE TABLE IF NOT EXISTS schedules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  story_id INT NOT NULL,
  available_date DATE NOT NULL,
  available_time VARCHAR(100) DEFAULT NULL,
  status ENUM('available', 'booked') DEFAULT 'available',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
);

-- Bookings Table (Tourist Bookings)
CREATE TABLE IF NOT EXISTS bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tourist_id INT NOT NULL,
  story_id INT NOT NULL,
  schedule_id INT NOT NULL,
  total_price DECIMAL(10,2) NOT NULL,
  payment_proof VARCHAR(255) DEFAULT NULL,
  status ENUM('pending_payment', 'waiting_verification', 'approved', 'rejected') DEFAULT 'pending_payment',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (tourist_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
  FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE
);

-- Favorites Table (Tourist Wishlist)
CREATE TABLE IF NOT EXISTS favorites (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tourist_id INT NOT NULL,
  story_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tourist_id, story_id),
  FOREIGN KEY (tourist_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
);

-- =========================================================================
-- 2. INITIAL DATABASE SEED DATA (To ensure database is populated immediately)
-- =========================================================================

-- Seed Default Superadmin (User ID: 1)
INSERT INTO users (id, name, email, password, role, status)
SELECT 1, 'Superadmin Memoara', 'admin@memoara.com', '$2a$10$4R3S1ayuQBnIujuMmpSOl.WbjZqMNa2f5zKY.Q21yVCjqGrsSYZbe', 'superadmin', 'approved'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = 1);

-- Seed Default Approved Pemandu (User ID: 2)
INSERT INTO users (id, name, email, password, role, status)
SELECT 2, 'Pemandu Nusantara', 'guide@memoara.com', '$2a$10$MtpxJpVCf8w5xCEZ7nVfj.ugqgOBhmVYo1rM4g6s/vSuZnvHJcVV.', 'guide', 'approved'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = 2);

-- Seed Default Historical Stories (linked to Guide User ID: 2)
INSERT INTO stories (id, guide_id, title, slug, era, region, synopsis, estimated_duration, cover_image, price)
SELECT 1, 2, 'Emas Hitam: Narasi Dari Kedalaman Tanah Sawahlunto', 'emas-hitam-sawahlunto', '1888 - 1920', 'Sumatera Barat', 'Ini bukan sekadar perjalanan ke kota tua, melainkan sebuah kronik tentang ambisi manusia yang menggali perut bumi demi kemakmuran kolonial. Kau akan menyusuri jejak dari tetesan keringat pertama di lorong gelap Mbah Soero, melintasi birokrasi kaku di jantung kota, hingga mendengar peluit terakhir sang raksasa besi Mak Itam.', '2 Hari 1 Malam', 'Sawahlunto old coal mine heritage cinematic', 150000.00
WHERE NOT EXISTS (SELECT 1 FROM stories WHERE id = 1);

INSERT INTO stories (id, guide_id, title, slug, era, region, synopsis, estimated_duration, cover_image, price)
SELECT 2, 2, 'Banten: Kronik Sang Penguasa Bandar Lada', 'kejayaan-maritim-banten', 'Abad 16 - 17', 'Banten', 'Susuri alur waktu dari kejayaan istana sultan, invasi ekonomi VOC yang licik, hingga warisan spiritual yang tak pernah padam di tanah para jawara. Ini adalah cerita tentang sebuah kota yang pernah menjadi pusat dunia, sebelum akhirnya perlahan memudar menjadi reruntuhan penuh kenangan.', '1 Hari', 'Old Banten Sultanate history cinematic', 120000.00
WHERE NOT EXISTS (SELECT 1 FROM stories WHERE id = 2);

INSERT INTO stories (id, guide_id, title, slug, era, region, synopsis, estimated_duration, cover_image, price)
SELECT 3, 2, 'Banda Neira: Aroma Pala di Atas Air Mata', 'banda-neira-rempah-berdarah', '1621 - 1942', 'Maluku', 'Kisah ini dimulai dari segenggam pala yang lebih berharga dari emas, memicu pembantaian yang memilukan, hingga akhirnya menjadi tempat di mana para pendiri bangsa merajut mimpi kemerdekaan di tengah pengasingan. Ikuti alur waktu dari darah hingga harapan di pulau kecil yang mengubah sejarah dunia.', '3 Hari 2 Malam', 'Banda Neira spice islands cinematic history', 250000.00
WHERE NOT EXISTS (SELECT 1 FROM stories WHERE id = 3);

-- Seed Story 1 Timelines (Sawahlunto)
INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 1, 1, 1, '09:00:00', 'Lubang Tambang Mbah Soero', '1888', '1888: Menembus Batas Kegelapan', 'Dahulu kala, Sawahlunto hanyalah hutan sunyi sebelum akhirnya ditemukan kandungan batu bara yang melimpah. Perjalananmu dimulai dari dalam Lubang Mbah Soero, tempat di mana para pekerja paksa mulai menggali harta hitam ini untuk kepentingan kolonial.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 1);

INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 2, 1, 2, '14:00:00', 'Gedung Info Box', '1892', '1892: Otak di Balik Sang Raksasa', 'Setelah melihat kegelapan di bawah tanah, cerita berlanjut ke Gedung Info Box. Di sinilah segala administrasi dan rencana besar dijalankan oleh para pejabat Belanda untuk mengatur ribuan ton batu bara yang keluar setiap harinya.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 2);

INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 3, 1, 3, '10:00:00', 'Museum Kereta Api Sawahlunto', '1918', '1918: Peluit Terakhir Mak Itam', 'Berawal dari stasiun ini, hasil tambang tersebut dikirim ke luar Sawahlunto menggunakan kereta api uap Mak Itam. Suasana stasiun ini menceritakan masa-masa paling sibuk di kota industri ini sebelum akhirnya semuanya menjadi sunyi.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 3);

-- Seed Story 2 Timelines (Banten)
INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 4, 2, 1, '08:00:00', 'Keraton Kaibon', '1552', '1552: Fajar di Keraton Kaibon', 'Dahulu kala, Keraton Kaibon adalah tempat tinggal yang damai bagi Sultan dan keluarganya. Cerita perjalananmu dimulai dari sisa-sisa kemegahan ini, membayangkan bagaimana kehidupan istana berjalan jauh sebelum peperangan datang menghancurkannya.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 4);

INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 5, 2, 2, '11:00:00', 'Benteng Speelwijk', '1682', '1682: Cengkeraman Sang Pendatang', 'Cerita kemudian bergeser ke masa konflik saat VOC mulai berkuasa. Di Benteng Speelwijk inilah mereka membangun pertahanan kuat untuk mengawasi perdagangan lada dan mengontrol wilayah Banten dengan ketat.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 5);

INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 6, 2, 3, '15:00:00', 'Masjid Agung Banten', 'Abad 16', 'Penutup: Menara yang Tak Pernah Rubuh', 'Perjalanan berakhir di Masjid Agung Banten. Meskipun banyak bangunan lain yang hancur karena zaman dan perang, masjid dan menaranya tetap berdiri kokoh sebagai simbol kekuatan spiritual rakyat Banten yang tak pernah padam.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 6);

-- Seed Story 3 Timelines (Banda Neira)
INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 7, 3, 1, '09:00:00', 'Benteng Belgica', '1621', '1621: Menatap Laut dari Belgica', 'Cerita dimulai dari Benteng Belgica yang megah. Dari atas sini, penjajah mengawasi setiap sudut pulau untuk memastikan tidak ada satupun buah pala yang keluar tanpa izin mereka, menandai masa-masa sulit bagi penduduk asli Banda.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 7);

INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 8, 3, 2, '14:00:00', 'Istana Mini', 'Abad 17', 'Puncak Kemewahan Kolonial', 'Setelah dari benteng, kita menuju ke Istana Mini. Di sinilah para petinggi Belanda tinggal dalam kemewahan, sangat kontras dengan kehidupan rakyat yang harus bekerja keras di kebun-kebun pala di bawah terik matahari.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 8);

INSERT INTO timelines (id, story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
SELECT 9, 3, 3, '10:00:00', 'Rumah Pengasingan Bung Hatta', '1936', '1936: Diskusi di Teras Bung Hatta', 'Berawal dari rumah pengasingan ini, suasana Banda mulai berubah menjadi tempat bertukar pikiran bagi para pejuang bangsa. Bung Hatta memanfaatkan waktu pengasingannya untuk mengajar anak-anak lokal, menanamkan semangat kemerdekaan di pulau kecil ini.'
WHERE NOT EXISTS (SELECT 1 FROM timelines WHERE id = 9);
