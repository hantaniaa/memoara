const express = require('express');
const path = require('path');
const fetch = require('node-fetch');
const db = require('./db/connection');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Serve frontend static files
app.use(express.static(path.join(__dirname, '..', 'memoara-frontend')));

// --- Auth APIs (/api/auth) ---

// POST /api/auth/register - Register Guide or Tourist
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password, role } = req.body;

  if (!name || !email || !password || !role) {
    return res.status(400).json({ message: 'Name, email, password, and role are required' });
  }

  if (!['guide', 'tourist'].includes(role)) {
    return res.status(400).json({ message: 'Invalid role. Must be either "guide" or "tourist"' });
  }

  try {
    // Check if email already exists
    const [existing] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Email is already registered' });
    }

    // Guides need approval, Tourists are auto-approved
    const status = role === 'guide' ? 'pending' : 'approved';

    const hashedPassword = await bcrypt.hash(password, 10);

    await db.execute(
      'INSERT INTO users (name, email, password, role, status) VALUES (?, ?, ?, ?, ?)',
      [name, email, hashedPassword, role, status]
    );

    res.status(201).json({
      message: role === 'guide'
        ? 'Registration successful! Please wait for Superadmin approval.'
        : 'Registration successful! You can now log in.',
      user: { name, email, role, status }
    });

  } catch (error) {
    console.error('Registration error:', error.message);
    res.status(500).json({ message: 'Registration failed' });
  }
});

// Simple In-Memory Rate Limiter to protect login endpoint against Brute Force
const failedLoginAttempts = new Map();
const loginRateLimiter = (req, res, next) => {
  const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const now = Date.now();
  const WINDOW_LIMIT = 2 * 60 * 1000; // 2 menit window
  const MAX_FAILED_ATTEMPTS = 5; // Maksimal 5 kali kegagalan sebelum diblokir

  if (failedLoginAttempts.has(ip)) {
    const attempts = failedLoginAttempts.get(ip).filter(timestamp => now - timestamp < WINDOW_LIMIT);
    failedLoginAttempts.set(ip, attempts);

    if (attempts.length >= MAX_FAILED_ATTEMPTS) {
      const timeRemaining = Math.ceil((WINDOW_LIMIT - (now - attempts[0])) / 1000);
      return res.status(429).json({
        message: `Terlalu banyak percobaan login yang gagal. Silakan coba lagi dalam ${timeRemaining} detik.`
      });
    }
  }

  next();
};

// POST /api/auth/login - Universal Login Endpoint
app.post('/api/auth/login', loginRateLimiter, async (req, res) => {
  const { email, password } = req.body;

  const recordFailedAttempt = () => {
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    const now = Date.now();
    if (!failedLoginAttempts.has(ip)) {
      failedLoginAttempts.set(ip, []);
    }
    failedLoginAttempts.get(ip).push(now);
  };

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  try {
    const [users] = await db.execute('SELECT * FROM users WHERE email = ?', [email]);
    if (users.length === 0) {
      recordFailedAttempt();
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const user = users[0];
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      recordFailedAttempt();
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    // Guides must be approved before logging in
    if (user.role === 'guide' && user.status !== 'approved') {
      recordFailedAttempt();
      return res.status(403).json({
        message: user.status === 'pending'
          ? 'Your guide account is pending Superadmin approval.'
          : 'Your guide account registration has been rejected by the Superadmin.'
      });
    }

    // Clear failed attempts for this IP on success
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    failedLoginAttempts.delete(ip);

    const sessionToken = crypto.randomBytes(32).toString('hex');
    await db.execute('UPDATE users SET session_token = ? WHERE id = ?', [sessionToken, user.id]);

    res.json({
      message: 'Login successful!',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        session_token: sessionToken
      }
    });

  } catch (error) {
    console.error('Login error:', error.message);
    res.status(500).json({ message: 'Login failed' });
  }
});

// POST /api/auth/logout - Logout Endpoint
app.post('/api/auth/logout', async (req, res) => {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    try {
      await db.execute('UPDATE users SET session_token = NULL WHERE session_token = ?', [token]);
    } catch (err) {
      console.error('Logout db update error:', err.message);
    }
  }
  res.json({ message: 'Logout successful!' });
});

// Middleware to verify session token and check roles (RBAC)
const requireAuth = (allowedRoles = []) => {
  return async (req, res, next) => {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Authentication required. Missing token.' });
    }

    const token = authHeader.substring(7);

    try {
      const [users] = await db.execute(
        'SELECT id, name, email, role, status FROM users WHERE session_token = ?',
        [token]
      );

      if (users.length === 0) {
        return res.status(401).json({ message: 'Invalid session or token expired.' });
      }

      const user = users[0];

      // Block inactive or rejected users
      if (user.role === 'guide' && user.status !== 'approved') {
        return res.status(403).json({ message: `Access denied. Guide account status is ${user.status}.` });
      }

      // Check role authorization
      if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
        return res.status(403).json({ message: 'Access forbidden. Insufficient permissions.' });
      }

      // Attach user object to request
      req.user = user;
      next();
    } catch (error) {
      console.error('Auth middleware error:', error.message);
      return res.status(500).json({ message: 'Internal authentication validation failure.' });
    }
  };
};

// --- Dynamic Stories APIs (/api/stories) ---

// GET /api/stories - Fetch all stories with their timelines
app.get('/api/stories', async (req, res) => {
  try {
    const [stories] = await db.execute('SELECT * FROM stories ORDER BY created_at DESC');

    const enrichedStories = [];
    for (const story of stories) {
      const [timelines] = await db.execute(
        'SELECT * FROM timelines WHERE story_id = ? ORDER BY session_number',
        [story.id]
      );
      enrichedStories.push({
        ...story,
        timelines
      });
    }

    res.json(enrichedStories);
  } catch (error) {
    console.error('Fetch stories error:', error.message);
    res.status(500).json({ message: 'Failed to fetch stories' });
  }
});

// GET /api/stories/:id - Fetch single story by ID or Slug with timeline and guide info
app.get('/api/stories/:id', async (req, res) => {
  const { id } = req.params;

  try {
    let query = 'SELECT * FROM stories WHERE id = ?';
    let param = id;

    // Support slug routing if parameter is not a number
    if (isNaN(id)) {
      query = 'SELECT * FROM stories WHERE slug = ?';
    }

    const [stories] = await db.execute(query, [param]);
    if (stories.length === 0) {
      return res.status(404).json({ message: 'Story not found' });
    }

    const story = stories[0];
    const [timelines] = await db.execute(
      'SELECT * FROM timelines WHERE story_id = ? ORDER BY session_number',
      [story.id]
    );

    const [guides] = await db.execute(
      'SELECT id, name, email FROM users WHERE id = ?',
      [story.guide_id]
    );

    res.json({
      ...story,
      guide: guides[0] || null,
      timelines
    });

  } catch (error) {
    console.error('Fetch single story error:', error.message);
    res.status(500).json({ message: 'Failed to fetch story details' });
  }
});

// GET /api/stories/search/:keyword - Search stories by title or synopsis
app.get('/api/stories/search/:keyword', async (req, res) => {
  const keyword = `%${req.params.keyword.toLowerCase()}%`;

  try {
    const [stories] = await db.execute(
      'SELECT * FROM stories WHERE LOWER(title) LIKE ? OR LOWER(synopsis) LIKE ?',
      [keyword, keyword]
    );

    const enrichedStories = [];
    for (const story of stories) {
      const [timelines] = await db.execute(
        'SELECT * FROM timelines WHERE story_id = ? ORDER BY session_number',
        [story.id]
      );
      enrichedStories.push({
        ...story,
        timelines
      });
    }

    res.json(enrichedStories);
  } catch (error) {
    console.error('Search stories error:', error.message);
    res.status(500).json({ message: 'Search failed' });
  }
});


// POST /api/stories - Create new Story (Approved Guide only)
app.post('/api/stories', requireAuth(['guide']), async (req, res) => {
  const { guide_id, title, slug, era, region, synopsis, estimated_duration, cover_image, price } = req.body;

  if (!guide_id || !title || !slug || !era || !region || !synopsis || !estimated_duration) {
    return res.status(400).json({ message: 'Missing required fields' });
  }

  try {
    if (parseInt(guide_id) !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. Guide ID mismatch.' });
    }

    // Check unique slug
    const [existing] = await db.execute('SELECT id FROM stories WHERE slug = ?', [slug]);
    if (existing.length > 0) {
      return res.status(400).json({ message: 'A story with this slug already exists.' });
    }

    // If cover_image is a base64 string, write it to public images folder
    let saved_cover_path = null;
    if (cover_image && cover_image.startsWith('data:image/')) {
      try {
        const fs = require('fs');
        const base64Data = cover_image.split(';base64,').pop();
        const match = cover_image.match(/^data:image\/(\w+);base64,/);
        const ext = match ? match[1] : 'jpg';
        const filename = `upload_${Date.now()}_${Math.floor(Math.random() * 1000)}.${ext}`;
        const uploadDir = path.join(__dirname, '..', 'memoara-frontend', 'images');

        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }

        const uploadPath = path.join(uploadDir, filename);
        fs.writeFileSync(uploadPath, base64Data, { encoding: 'base64' });
        saved_cover_path = `images/${filename}`;
        console.log('Successfully saved uploaded cover image:', saved_cover_path);
      } catch (err) {
        console.error('Error saving uploaded cover image:', err.message);
        saved_cover_path = null;
      }
    }

    const [result] = await db.execute(
      `INSERT INTO stories (guide_id, title, slug, era, region, synopsis, estimated_duration, cover_image, price)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [guide_id, title, slug, era, region, synopsis, estimated_duration, saved_cover_path, price || 0.00]
    );

    res.status(201).json({
      message: 'Story created successfully!',
      story_id: result.insertId
    });

  } catch (error) {
    console.error('Create story error:', error.message);
    res.status(500).json({ message: 'Failed to create story' });
  }
});

// POST /api/stories/:id/timeline - Define 3 Timeline sessions for a story
app.post('/api/stories/:id/timeline', requireAuth(['guide']), async (req, res) => {
  const { id } = req.params;
  const { timelines } = req.body;

  if (!timelines || !Array.isArray(timelines) || timelines.length === 0) {
    return res.status(400).json({ message: 'Timelines array is required' });
  }

  try {
    const [stories] = await db.execute('SELECT id, guide_id FROM stories WHERE id = ?', [id]);
    if (stories.length === 0) {
      return res.status(404).json({ message: 'Story not found' });
    }
    if (stories[0].guide_id !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You do not own this story.' });
    }

    // Clear old timelines if any
    await db.execute('DELETE FROM timelines WHERE story_id = ?', [id]);

    for (const session of timelines) {
      const { session_number, visit_time, destination_name, historical_year, activity_title, activity_description } = session;

      await db.execute(
        `INSERT INTO timelines (story_id, session_number, visit_time, destination_name, historical_year, activity_title, activity_description)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, session_number, visit_time, destination_name, historical_year || null, activity_title, activity_description]
      );
    }

    res.status(201).json({ message: 'Story timelines created successfully!' });

  } catch (error) {
    console.error('Create timelines error:', error.message);
    res.status(500).json({ message: 'Failed to create timelines' });
  }
});

// PUT /api/stories/:id - Update existing Story (Approved Guide only)
app.put('/api/stories/:id', requireAuth(['guide']), async (req, res) => {
  const { id } = req.params;
  const { guide_id, title, era, region, synopsis, estimated_duration, cover_image, price } = req.body;

  if (!guide_id || !title || !era || !region || !synopsis || !estimated_duration) {
    return res.status(400).json({ message: 'Missing required fields' });
  }

  try {
    // Validate guide owns the story
    const [stories] = await db.execute('SELECT guide_id FROM stories WHERE id = ?', [id]);
    if (stories.length === 0) {
      return res.status(404).json({ message: 'Story not found' });
    }
    if (stories[0].guide_id !== req.user.id || parseInt(guide_id) !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You can only edit your own stories.' });
    }

    let saved_cover_path = null;
    let coverQueryPart = '';
    let queryParams = [title, era, region, synopsis, estimated_duration, price || 0.00];

    // If cover_image is a base64 string, write it to public images folder
    if (cover_image && cover_image.startsWith('data:image/')) {
      try {
        const fs = require('fs');
        const base64Data = cover_image.split(';base64,').pop();
        const match = cover_image.match(/^data:image\/(\w+);base64,/);
        const ext = match ? match[1] : 'jpg';
        const filename = `upload_${Date.now()}_${Math.floor(Math.random() * 1000)}.${ext}`;
        const uploadDir = path.join(__dirname, '..', 'memoara-frontend', 'images');

        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }

        const uploadPath = path.join(uploadDir, filename);
        fs.writeFileSync(uploadPath, base64Data, { encoding: 'base64' });
        saved_cover_path = `images/${filename}`;
        coverQueryPart = ', cover_image = ?';
        queryParams.push(saved_cover_path);
      } catch (err) {
        console.error('Error saving uploaded cover image:', err.message);
      }
    } else if (cover_image === null || cover_image === '') {
      // if we pass explicitly null or empty, it means we remove it
      // but maybe it's better to keep old cover if not passed.
      // The UI will pass cover_image only if changed.
    }

    queryParams.push(id);

    await db.execute(
      `UPDATE stories SET title = ?, era = ?, region = ?, synopsis = ?, estimated_duration = ?, price = ?${coverQueryPart} WHERE id = ?`,
      queryParams
    );

    res.json({ message: 'Story updated successfully!' });

  } catch (error) {
    console.error('Update story error:', error.message);
    res.status(500).json({ message: 'Failed to update story' });
  }
});

// DELETE /api/stories/:id - Delete a Story (Approved Guide only)
app.delete('/api/stories/:id', requireAuth(['guide']), async (req, res) => {
  const { id } = req.params;
  const { guide_id } = req.body;

  if (!guide_id) {
    return res.status(400).json({ message: 'Guide ID is required' });
  }

  try {
    const [stories] = await db.execute('SELECT guide_id FROM stories WHERE id = ?', [id]);
    if (stories.length === 0) {
      return res.status(404).json({ message: 'Story not found' });
    }
    if (stories[0].guide_id !== req.user.id || parseInt(guide_id) !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You can only delete your own stories.' });
    }

    await db.execute('DELETE FROM stories WHERE id = ?', [id]);
    res.json({ message: 'Story deleted successfully!' });

  } catch (error) {
    console.error('Delete story error:', error.message);
    res.status(500).json({ message: 'Failed to delete story' });
  }
});

// --- Schedules APIs (/api/schedules) ---

// GET /api/schedules/:story_id - Get available schedules for a story
app.get('/api/schedules/:story_id', async (req, res) => {
  const { story_id } = req.params;
  try {
    const [rows] = await db.execute(
      'SELECT * FROM schedules WHERE story_id = ? ORDER BY available_date ASC',
      [story_id]
    );
    res.json(rows);
  } catch (error) {
    console.error('Fetch schedules error:', error.message);
    res.status(500).json({ message: 'Failed to fetch schedules' });
  }
});

// POST /api/schedules - Create new schedule (Guide only, must be story owner)
app.post('/api/schedules', requireAuth(['guide']), async (req, res) => {
  const { story_id, available_date, available_time, guide_id } = req.body;
  if (!story_id || !available_date || !guide_id) {
    return res.status(400).json({ message: 'Story ID, Guide ID, and available date are required' });
  }
  try {
    // Enforce "Hak Paten" guide ownership check
    const [stories] = await db.execute('SELECT guide_id FROM stories WHERE id = ?', [story_id]);
    if (stories.length === 0) {
      return res.status(404).json({ message: 'Story not found' });
    }
    if (stories[0].guide_id !== req.user.id || parseInt(guide_id) !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You can only set availability schedules for your own stories.' });
    }

    await db.execute(
      'INSERT INTO schedules (story_id, available_date, available_time, status) VALUES (?, ?, ?, "available")',
      [story_id, available_date, available_time || '09:00 - 17:00']
    );
    res.status(201).json({ message: 'Schedule created successfully!' });
  } catch (error) {
    console.error('Create schedule error:', error.message);
    res.status(500).json({ message: 'Failed to create schedule' });
  }
});

// --- Bookings APIs (/api/bookings) ---

// POST /api/bookings - Create a booking (Tourist only)
app.post('/api/bookings', requireAuth(['tourist']), async (req, res) => {
  const { tourist_id, story_id, schedule_id, total_price } = req.body;
  if (!tourist_id || !story_id || !schedule_id || !total_price) {
    return res.status(400).json({ message: 'Missing required fields' });
  }
  try {
    if (parseInt(tourist_id) !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. Tourist ID mismatch.' });
    }
    // Ensure schedule is available
    const [schedules] = await db.execute('SELECT status FROM schedules WHERE id = ?', [schedule_id]);
    if (schedules.length === 0 || schedules[0].status !== 'available') {
      return res.status(400).json({ message: 'Selected schedule slot is no longer available' });
    }

    // Insert booking
    const [result] = await db.execute(
      `INSERT INTO bookings (tourist_id, story_id, schedule_id, total_price, status)
       VALUES (?, ?, ?, ?, 'pending_payment')`,
      [tourist_id, story_id, schedule_id, total_price]
    );

    // Mark schedule as booked
    await db.execute('UPDATE schedules SET status = "booked" WHERE id = ?', [schedule_id]);

    res.status(201).json({
      message: 'Booking created successfully!',
      booking_id: result.insertId
    });
  } catch (error) {
    console.error('Create booking error:', error.message);
    res.status(500).json({ message: 'Failed to create booking' });
  }
});

// GET /api/bookings/tourist/:tourist_id - Get bookings for a tourist
app.get('/api/bookings/tourist/:tourist_id', requireAuth(['tourist', 'superadmin']), async (req, res) => {
  const { tourist_id } = req.params;
  try {
    if (req.user.role !== 'superadmin' && req.user.id !== parseInt(tourist_id)) {
      return res.status(403).json({ message: 'Access denied. You can only access your own bookings.' });
    }
    const [rows] = await db.execute(
      `SELECT b.*, s.title as story_title, s.cover_image, sch.available_date, sch.available_time
       FROM bookings b
       JOIN stories s ON b.story_id = s.id
       JOIN schedules sch ON b.schedule_id = sch.id
       WHERE b.tourist_id = ?
       ORDER BY b.created_at DESC`,
      [tourist_id]
    );
    res.json(rows);
  } catch (error) {
    console.error('Fetch tourist bookings error:', error.message);
    res.status(500).json({ message: 'Failed to fetch tourist bookings' });
  }
});

// PATCH /api/bookings/:id/status - Update booking status
app.patch('/api/bookings/:id/status', requireAuth(['superadmin']), async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  if (!status) {
    return res.status(400).json({ message: 'Status is required' });
  }
  try {
    await db.execute('UPDATE bookings SET status = ? WHERE id = ?', [status, id]);
    res.json({ message: 'Booking status updated successfully!' });
  } catch (error) {
    console.error('Update booking status error:', error.message);
    res.status(500).json({ message: 'Failed to update booking status' });
  }
});

// PATCH /api/bookings/:id/payment - Upload payment proof
app.patch('/api/bookings/:id/payment', requireAuth(['tourist']), async (req, res) => {
  const { id } = req.params;
  const { payment_proof_base64 } = req.body;

  if (!payment_proof_base64) {
    return res.status(400).json({ message: 'Payment proof is required' });
  }

  try {
    // Prevent IDOR: ensure tourist owns this booking
    const [bookings] = await db.execute('SELECT tourist_id FROM bookings WHERE id = ?', [id]);
    if (bookings.length === 0) {
      return res.status(404).json({ message: 'Booking not found' });
    }
    if (bookings[0].tourist_id !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You do not own this booking.' });
    }
    let saved_proof_path = null;
    if (payment_proof_base64.startsWith('data:image/')) {
      const fs = require('fs');
      const base64Data = payment_proof_base64.split(';base64,').pop();
      const match = payment_proof_base64.match(/^data:image\/(\w+);base64,/);
      const ext = match ? match[1] : 'jpg';
      const filename = `payment_${id}_${Date.now()}_${Math.floor(Math.random() * 1000)}.${ext}`;
      const uploadDir = path.join(__dirname, '..', 'memoara-frontend', 'images');

      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }

      const uploadPath = path.join(uploadDir, filename);
      fs.writeFileSync(uploadPath, base64Data, { encoding: 'base64' });
      saved_proof_path = `images/${filename}`;
    } else {
      return res.status(400).json({ message: 'Invalid image format' });
    }

    await db.execute('UPDATE bookings SET payment_proof = ?, status = "waiting_verification" WHERE id = ?', [saved_proof_path, id]);
    res.json({ message: 'Payment proof uploaded successfully!' });
  } catch (error) {
    console.error('Upload payment proof error:', error.message);
    res.status(500).json({ message: 'Failed to upload payment proof' });
  }
});

// --- Superadmin APIs (/api/admin) ---

// GET /api/admin/guides - List all guides
app.get('/api/admin/guides', requireAuth(['superadmin']), async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT id, name, email, status, created_at FROM users WHERE role = "guide" ORDER BY created_at DESC');
    res.json(rows);
  } catch (error) {
    console.error('Fetch admin guides error:', error.message);
    res.status(500).json({ message: 'Failed to fetch guides' });
  }
});

// GET /api/admin/tourists - List all tourists with booking count
app.get('/api/admin/tourists', requireAuth(['superadmin']), async (req, res) => {
  try {
    const [rows] = await db.execute(
      `SELECT u.id, u.name, u.email, u.created_at, COUNT(b.id) AS booking_count
       FROM users u
       LEFT JOIN bookings b ON u.id = b.tourist_id
       WHERE u.role = "tourist"
       GROUP BY u.id, u.name, u.email, u.created_at
       ORDER BY booking_count DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error('Fetch admin tourists error:', error.message);
    res.status(500).json({ message: 'Failed to fetch tourists list' });
  }
});

// PATCH /api/admin/guides/:id/status - Approve or reject guide
app.patch('/api/admin/guides/:id/status', requireAuth(['superadmin']), async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  if (!status || !['approved', 'rejected', 'pending'].includes(status)) {
    return res.status(400).json({ message: 'Valid status is required' });
  }
  try {
    await db.execute('UPDATE users SET status = ? WHERE id = ?', [status, id]);
    res.json({ message: `Guide status updated to ${status}!` });
  } catch (error) {
    console.error('Update admin guide status error:', error.message);
    res.status(500).json({ message: 'Failed to update guide status' });
  }
});

// GET /api/admin/bookings - List all bookings
app.get('/api/admin/bookings', requireAuth(['superadmin']), async (req, res) => {
  try {
    const [rows] = await db.execute(
      `SELECT b.*, 
              u.name as tourist_name, u.email as tourist_email, 
              s.title as story_title, 
              g.name as guide_name,
              sch.available_date, sch.available_time
       FROM bookings b
       JOIN users u ON b.tourist_id = u.id
       JOIN stories s ON b.story_id = s.id
       JOIN users g ON s.guide_id = g.id
       JOIN schedules sch ON b.schedule_id = sch.id
       ORDER BY b.created_at DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error('Fetch admin bookings error:', error.message);
    res.status(500).json({ message: 'Failed to fetch admin bookings' });
  }
});

// --- Wikipedia API Proxy ---
app.get('/api/wiki/:query', async (req, res) => {
  const query = req.params.query;
  const url = `https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`;

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Wiki API error');

    const data = await response.json();
    res.json({
      extract: data.extract || null,
      thumbnail: data.thumbnail || null
    });
  } catch (error) {
    res.json({
      extract: null,
      thumbnail: null
    });
  }
});

// --- Favorites APIs (/api/favorites) ---

// GET /api/favorites/tourist/:tourist_id - Get favorite stories
app.get('/api/favorites/tourist/:tourist_id', requireAuth(['tourist']), async (req, res) => {
  const { tourist_id } = req.params;
  try {
    if (req.user.id !== parseInt(tourist_id)) {
      return res.status(403).json({ message: 'Access denied. Tourist ID mismatch.' });
    }
    const [rows] = await db.execute(
      `SELECT f.id as favorite_id, s.* 
       FROM favorites f
       JOIN stories s ON f.story_id = s.id
       WHERE f.tourist_id = ?
       ORDER BY f.created_at DESC`,
      [tourist_id]
    );
    res.json(rows);
  } catch (error) {
    console.error('Fetch favorites error:', error.message);
    res.status(500).json({ message: 'Failed to fetch favorites' });
  }
});

// POST /api/favorites - Add to favorites
app.post('/api/favorites', requireAuth(['tourist']), async (req, res) => {
  const { tourist_id, story_id } = req.body;
  if (!tourist_id || !story_id) return res.status(400).json({ message: 'Missing fields' });
  try {
    if (req.user.id !== parseInt(tourist_id)) {
      return res.status(403).json({ message: 'Access denied. Tourist ID mismatch.' });
    }
    await db.execute('INSERT IGNORE INTO favorites (tourist_id, story_id) VALUES (?, ?)', [tourist_id, story_id]);
    res.json({ message: 'Story added to favorites' });
  } catch (error) {
    console.error('Add favorite error:', error.message);
    res.status(500).json({ message: 'Failed to add to favorites' });
  }
});

// DELETE /api/favorites - Remove from favorites
app.delete('/api/favorites', requireAuth(['tourist']), async (req, res) => {
  const { tourist_id, story_id } = req.body;
  if (!tourist_id || !story_id) return res.status(400).json({ message: 'Missing fields' });
  try {
    if (req.user.id !== parseInt(tourist_id)) {
      return res.status(403).json({ message: 'Access denied. Tourist ID mismatch.' });
    }
    await db.execute('DELETE FROM favorites WHERE tourist_id = ? AND story_id = ?', [tourist_id, story_id]);
    res.json({ message: 'Story removed from favorites' });
  } catch (error) {
    console.error('Remove favorite error:', error.message);
    res.status(500).json({ message: 'Failed to remove from favorites' });
  }
});

// Initialize favorites table just in case it doesn't exist without restarting docker DB container
db.execute(`
CREATE TABLE IF NOT EXISTS favorites (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tourist_id INT NOT NULL,
  story_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tourist_id, story_id),
  FOREIGN KEY (tourist_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
)
`).catch(err => console.error("Error creating favorites table:", err));

// Ensure session_token column exists in users table
(async () => {
  try {
    const [columns] = await db.execute(`
      SELECT COLUMN_NAME 
      FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'session_token'
    `, [process.env.DB_NAME || 'memoara']);

    if (columns.length === 0) {
      await db.execute('ALTER TABLE users ADD COLUMN session_token VARCHAR(255) NULL');
      console.log('Successfully added session_token column to users table.');
    }
  } catch (err) {
    console.error('Error verifying/adding session_token column:', err.message);
  }
})();

// Start Server
app.listen(PORT, () => {
  console.log(`Server Memoara running on port ${PORT}`);
});
