# Выкладка зимовальных ям и списков рыб на https://spearfishing.space
# Запуск из PowerShell:
#   cd E:\Работа\spearfishing\spearfishing
#   powershell -ExecutionPolicy Bypass -File .\deploy.ps1
# Пароль root SSH скрипт спросит сам. В этот файл он не записан.
# Базу на сервере скрипт не удаляет: docker compose down -v не вызывается.

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$files = @(
  'Dockerfile',
  'backend/src/db/schema-pg.ts',
  'backend/src/db/schema.ts',
  'backend/src/db/trip-ddl.ts',
  'backend/src/db/seed-reference-data.ts',
  'backend/src/index.ts',
  'backend/src/trip/pits.ts',
  'backend/src/trip/risk.ts',
  'backend/data/fish-species.json',
  'backend/data/wintering-pits-34-2.geojson',
  'data/wintering-pits-34-2.geojson',
  'frontend/src/api/client.ts',
  'frontend/src/components/VerdictPanel.tsx',
  'frontend/src/disclaimer.ts',
  'frontend/src/pages/MapPage.tsx',
  'frontend/src/pages/WaterBodyPage.tsx',
  'scripts/parse-wintering-pits.py',
  'scripts/check-pits.py',
  'deploy.ps1'
)

Write-Host '1/3 Коммит ям и списков рыб'
git add -- $files
if ($LASTEXITCODE -ne 0) { throw "git add завершился с кодом $LASTEXITCODE" }

$staged = git diff --cached --name-only
if ($staged) {
  git commit -m "Show decree wintering pits on the map and sourced fish lists on water cards."
  if ($LASTEXITCODE -ne 0) { throw "git commit завершился с кодом $LASTEXITCODE" }
} else {
  Write-Host 'Новых правок для коммита нет.'
}

Write-Host '2/3 Отправка на GitHub'
git push origin master
if ($LASTEXITCODE -ne 0) { throw "git push завершился с кодом $LASTEXITCODE" }

Write-Host '3/3 Сборка на сервере. Сейчас спросит пароль root.'
$remote = @'
set -e
cd ~/spearfishing/spearfishing
git pull --ff-only
docker compose up -d --build
ok=0
i=0
while [ "$i" -lt 40 ]; do
  code=$(curl -s -o /tmp/spear-pits.json -w "%{http_code}" "http://127.0.0.1:3005/api/wintering-pits?date=2027-01-02" || true)
  if [ "$code" = "200" ]; then
    ok=1
    break
  fi
  i=$((i + 1))
  sleep 3
done
if [ "$ok" != "1" ]; then
  echo "API зимовальных ям не ответил"
  docker compose logs --tail 80
  exit 1
fi
docker compose exec -T app node -e "fetch('http://127.0.0.1:3003/api/wintering-pits?date=2027-01-02').then(r=>r.json()).then(d=>{const n=(d.pits||[]).length; console.log('pits', n); if(n!==192) process.exit(1)}).catch(e=>{console.error(e); process.exit(1)})"
docker compose exec -T app node -e "fetch('http://127.0.0.1:3003/api/water-bodies?date=2027-01-02').then(r=>r.json()).then(d=>{const waters=d.waterBodies||d; const fish=waters.filter(w=>w.fishSpecies).length; console.log('waters', waters.length, 'fish', fish); if(fish<1) process.exit(1)}).catch(e=>{console.error(e); process.exit(1)})"
map=$(curl -sk -m 20 -o /dev/null -w "%{http_code}" https://spearfishing.space/map)
echo "https:$map"
if [ "$map" != "200" ]; then
  exit 1
fi
'@

$remote = $remote -replace "`r", ""
$b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($remote))
ssh -t root@185.244.50.22 ("echo " + $b64 + " | base64 -d | bash")
if ($LASTEXITCODE -ne 0) { throw "Выкладка на сервер завершилась с кодом $LASTEXITCODE" }

Write-Host 'Готово. Обновите карту через Ctrl+F5: https://spearfishing.space/map'
