# Watches for GNN+Transformer and shot data tasks to complete,
# then runs the final pipeline and fires a Windows desktop notification.

$GnnOutput   = "C:\Users\Lenovo\AppData\Local\Temp\claude\c--Users-Lenovo-OneDrive-Desktop-seniorproject\7a88ca4d-4201-4fd0-becc-82bb23f9f0bf\tasks\bxrntrlkc.output"
$ShotOutput  = "C:\Users\Lenovo\AppData\Local\Temp\claude\c--Users-Lenovo-OneDrive-Desktop-seniorproject\7a88ca4d-4201-4fd0-becc-82bb23f9f0bf\tasks\b7yeuxcfv.output"
$AiDir       = "C:\Users\Lenovo\OneDrive\Desktop\seniorproject\ai"

function Show-Notification($title, $message) {
    [System.Reflection.Assembly]::LoadWithPartialName("System.Windows.Forms") | Out-Null
    $n = New-Object System.Windows.Forms.NotifyIcon
    $n.Icon = [System.Drawing.SystemIcons]::Information
    $n.Visible = $true
    $n.BalloonTipTitle = $title
    $n.BalloonTipText  = $message
    $n.ShowBalloonTip(10000)
    Start-Sleep -Seconds 10
    $n.Dispose()
}

function Is-Done($path, $keyword) {
    if (-not (Test-Path $path)) { return $false }
    return (Get-Content $path -Raw) -match $keyword
}

Write-Host "Watching for tasks to complete..."

# Wait for both to finish
while ($true) {
    $gnnDone  = Is-Done $GnnOutput  "Now run: python ai/training/train_models.py"
    $shotDone = Is-Done $ShotOutput "team_shot_maps.npz"
    if ($gnnDone -and $shotDone) { break }
    if (-not $gnnDone)  { Write-Host "  GNN+Transformer still running..." }
    if (-not $shotDone) { Write-Host "  Shot data still fetching..." }
    Start-Sleep -Seconds 30
}

Write-Host "Both done! Running shot CNN + final retrain..."
Show-Notification "Step 1 Done" "GNN + Transformer + Shot data ready. Starting final retrain..."

Set-Location $AiDir
python training/build_dl_features.py --skip-shots
python training/train_models.py

Show-Notification "AI Training Complete!" "All 3 DL models done. Models saved and ready. Macro-F1 result in terminal."
Write-Host "ALL DONE. Check terminal for final accuracy numbers."
