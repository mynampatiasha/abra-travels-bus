# Starts the Abra Travels BullMQ worker + outbox relay (watch mode).
$env:MONGODB_URI = 'mongodb://localhost:27017/abra_travels?directConnection=true'
Set-Location "$PSScriptRoot\backend"
npm run worker:dev
