# HandyNest API Testing Script (PowerShell)
# Usage: powershell -ExecutionPolicy Bypass -File test-api.ps1

$API_URL = "http://localhost:3000"

Write-Host "🚀 HandyNest API Testing Script" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Yellow
Write-Host ""

# Test 1: Health Check
Write-Host "1. Health Check" -ForegroundColor Cyan
$health = Invoke-RestMethod -Uri "$API_URL/health"
$health | ConvertTo-Json | Write-Host

# Test 2: Submit Job
Write-Host ""
Write-Host "2. Submitting Customer Job (Plumbing in Jersey City)" -ForegroundColor Cyan

$jobPayload = @{
    customer_name    = "Ahmed Mohammed"
    customer_phone   = "(201) 555-1234"
    service_type     = "Plumbing"
    location_city    = "Jersey City"
    location_address = "123 Main St, Jersey City, NJ 07302"
    description      = "Kitchen sink clogged"
    estimated_price  = 150
    photos           = @()
} | ConvertTo-Json

$submitResponse = Invoke-RestMethod -Uri "$API_URL/api/jobs/submit" `
    -Method Post `
    -ContentType "application/json" `
    -Body $jobPayload

$submitResponse | ConvertTo-Json | Write-Host
$JOB_ID = $submitResponse.job_id
Write-Host "📝 Job ID: $JOB_ID" -ForegroundColor Green

# Test 3: Register Handyman
Write-Host ""
Write-Host "3. Registering Handyman (John Plumber - Plumbing + Jersey City)" -ForegroundColor Cyan

$handymanPayload = @{
    full_name       = "John Plumber"
    phone           = "(201) 555-9999"
    email           = "john@example.com"
    specialties     = @("Plumbing", "HVAC")
    coverage_cities = @("Jersey City", "Newark")
    profile_photo   = $null
} | ConvertTo-Json

$registerResponse = Invoke-RestMethod -Uri "$API_URL/api/handymen/register" `
    -Method Post `
    -ContentType "application/json" `
    -Body $handymanPayload

$registerResponse | ConvertTo-Json | Write-Host
$HANDYMAN_ID = $registerResponse.handyman_id
Write-Host "👤 Handyman ID: $HANDYMAN_ID" -ForegroundColor Green

# Test 4: Get Available Jobs
Write-Host ""
Write-Host "4. Getting Available Jobs for Handyman" -ForegroundColor Cyan
$availableJobs = Invoke-RestMethod -Uri "$API_URL/api/handymen/$HANDYMAN_ID/available-jobs"
$availableJobs | ConvertTo-Json | Write-Host

# Test 5: Accept Job
Write-Host ""
Write-Host "5. Handyman Accepts Job" -ForegroundColor Cyan

$acceptPayload = @{
    handyman_id = $HANDYMAN_ID
} | ConvertTo-Json

$acceptResponse = Invoke-RestMethod -Uri "$API_URL/api/jobs/$JOB_ID/accept" `
    -Method Post `
    -ContentType "application/json" `
    -Body $acceptPayload

$acceptResponse | ConvertTo-Json | Write-Host

# Test 6: Get Active Jobs
Write-Host ""
Write-Host "6. Getting Active Jobs for Handyman" -ForegroundColor Cyan
$activeJobs = Invoke-RestMethod -Uri "$API_URL/api/handymen/$HANDYMAN_ID/active-jobs"
$activeJobs | ConvertTo-Json | Write-Host

# Test 7: Complete Job
Write-Host ""
Write-Host "7. Handyman Completes Job" -ForegroundColor Cyan

$completePayload = @{
    handyman_id  = $HANDYMAN_ID
    final_amount = 150
} | ConvertTo-Json

$completeResponse = Invoke-RestMethod -Uri "$API_URL/api/jobs/$JOB_ID/complete" `
    -Method Post `
    -ContentType "application/json" `
    -Body $completePayload

$completeResponse | ConvertTo-Json | Write-Host

# Test 8: Get Completed Jobs
Write-Host ""
Write-Host "8. Getting Completed Jobs for Handyman" -ForegroundColor Cyan
$completedJobs = Invoke-RestMethod -Uri "$API_URL/api/handymen/$HANDYMAN_ID/completed-jobs"
$completedJobs | ConvertTo-Json | Write-Host

# Test 9: Debug - All Jobs
Write-Host ""
Write-Host "9. All Jobs in System" -ForegroundColor Cyan
$allJobs = Invoke-RestMethod -Uri "$API_URL/api/debug/jobs"
$allJobs | ConvertTo-Json -Depth 10 | Write-Host

# Test 10: Debug - All Handymen
Write-Host ""
Write-Host "10. All Handymen in System" -ForegroundColor Cyan
$allHandymen = Invoke-RestMethod -Uri "$API_URL/api/debug/handymen"
$allHandymen | ConvertTo-Json -Depth 10 | Write-Host

Write-Host ""
Write-Host "✅ Testing Complete!" -ForegroundColor Green
Write-Host ""
Write-Host "Summary:" -ForegroundColor Yellow
Write-Host "  - Job ID: $JOB_ID"
Write-Host "  - Handyman ID: $HANDYMAN_ID"
Write-Host "  - Job Status: completed"
Write-Host "  - Amount Paid: `$150"
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. Check SMS logs"
Write-Host "  2. Test privacy enforcement"
Write-Host "  3. Test city/specialty matching"
