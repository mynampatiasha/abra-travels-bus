# Starts the Abra Travels backend API on http://localhost:4000 (watch mode).
$env:CORS_ALLOWED_ORIGINS = 'http://localhost:3000,http://localhost:5001,http://localhost:5002,http://localhost:5003,http://localhost:5004'
$env:MONGODB_URI = 'mongodb://localhost:27017/abra_travels?directConnection=true'
Set-Location "$PSScriptRoot\backend"
npm run start:dev
