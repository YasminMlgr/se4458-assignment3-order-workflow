#!/usr/bin/env bash
# Deploys everything from Azure Cloud Shell (Bash). Safe to run again.
set -euo pipefail
cd "$(dirname "$0")/.."
RG=${RG:-rg-order}
SCHEDULE_STATE=${SCHEDULE_STATE:-Enabled}
COSMOS_FREE_TIER=${COSMOS_FREE_TIER:-true}

echo "== 1/4 Registering Azure services (first time takes a few minutes)"
for ns in Microsoft.Storage Microsoft.DocumentDB Microsoft.Web Microsoft.Logic Microsoft.EventGrid Microsoft.Insights Microsoft.OperationalInsights Microsoft.AlertsManagement; do
  az provider register --namespace "$ns" --wait --only-show-errors
done

# Azure for Students only allows some regions. Pick one that also supports Flex Consumption.
if [ -z "${LOCATION:-}" ]; then
  norm() { tr '[:upper:]' '[:lower:]' | tr -d ' '; }
  allowed=$(az policy assignment list --query "[].parameters.listOfAllowedLocations.value[]" -o tsv | norm)
  flex=$(az functionapp list-flexconsumption-locations --query "[].name" -o tsv | norm)
  for r in westeurope swedencentral germanywestcentral francecentral polandcentral italynorth switzerlandnorth northeurope uksouth $allowed; do
    if { [ -z "$allowed" ] || grep -qx "$r" <<<"$allowed"; } && grep -qx "$r" <<<"$flex"; then LOCATION=$r; break; fi
  done
fi
[ -n "${LOCATION:-}" ] || { echo "No allowed region supports Flex Consumption. Allowed: $allowed"; exit 1; }
echo "Region: $LOCATION"
az group create -n "$RG" -l "$LOCATION" --only-show-errors -o none

echo "== 2/4 Storage, database, monitoring, function app (about 5-10 minutes)"
az deployment group create -g "$RG" -n main -f infra/main.bicep \
  -p location="$LOCATION" cosmosFreeTier="$COSMOS_FREE_TIER" -o none
out() { az deployment group show -g "$RG" -n main --query "properties.outputs.$1.value" -o tsv; }
FUNC=$(out functionAppName); STORAGE=$(out storageName); LOGS=$(out logsName)

echo "== 3/4 Publishing the 12 functions"
(cd src && npm install --omit=dev --silent && rm -f ../app.zip && zip -qr ../app.zip .)
az functionapp deployment source config-zip -g "$RG" -n "$FUNC" --src app.zip -o none
for _ in $(seq 1 30); do
  count=$(az functionapp function list -g "$RG" -n "$FUNC" --query "length(@)" -o tsv 2>/dev/null || echo 0)
  [ "$count" = "12" ] && break
  sleep 10
done
[ "$count" = "12" ] || { echo "Only $count of 12 functions are visible. Wait 2 minutes and run this script again."; exit 1; }

echo "== 4/4 Workflows, Event Grid rule, schedule, alert"
deploy_workflows() {
  az deployment group create -g "$RG" -n workflows -f infra/workflows.bicep \
    -p location="$LOCATION" functionAppName="$FUNC" storageName="$STORAGE" logsName="$LOGS" \
    scheduleState="$SCHEDULE_STATE" -o none
}
deploy_workflows || { echo "Retrying in 60 seconds..."; sleep 60; deploy_workflows; }
echo "DONE. Resource group: $RG"
