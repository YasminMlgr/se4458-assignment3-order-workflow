#!/usr/bin/env bash
# bash scripts/scheduler.sh off   (pause the report schedule)   |   on  (resume)
set -euo pipefail
case "${1:-}" in on) action=enable ;; off) action=disable ;; *) echo "Usage: $0 on|off"; exit 1 ;; esac
id=$(az resource show -g "${RG:-rg-order}" -n order-reporting --resource-type Microsoft.Logic/workflows --query id -o tsv)
az resource invoke-action --ids "$id" --action "$action" -o none
echo "Report schedule: $1"
