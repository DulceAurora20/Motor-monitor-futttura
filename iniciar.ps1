taskkill /IM mosquitto.exe /F 2>$null
taskkill /IM node.exe /F 2>$null
Start-Sleep -Seconds 1

Start-Process powershell -ArgumentList "-NoExit", "-Command", "& 'C:\Program Files\mosquitto\mosquitto.exe' -c 'C:\Users\DELL\OneDrive\Desktop\MOTOR-MONITOR-FUTTTURA\backend\mosquitto_motor.conf' -v"
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd 'C:\Users\DELL\OneDrive\Desktop\MOTOR-MONITOR-FUTTTURA\backend'; node server.js"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd 'C:\Users\DELL\OneDrive\Desktop\MOTOR-MONITOR-FUTTTURA\frontend'; npm run dev"