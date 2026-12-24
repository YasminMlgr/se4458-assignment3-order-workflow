#!/usr/bin/env bash
# Deletes EVERY resource of this project. Azure asks you to confirm.
az group delete -n "${RG:-rg-order}"
