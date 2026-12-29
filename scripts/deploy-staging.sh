#!/bin/sh
# 部署前端到「測試環境」（不影響正式站）：
#   會員端 https://redrock-staging-member.web.app ／ 員工端 https://redrock-staging-staff.web.app
# 後端測試環境：https://redrock-api-staging-staging.up.railway.app（Railway staging 環境，連 staging 分支）
set -e
cd "$(dirname "$0")/.."
export VITE_API_BASE=https://redrock-api-staging-staging.up.railway.app
export VITE_ENV_LABEL=STAGING
export BUILD_SUFFIX=-stg   # 輸出到 dist-member-stg／dist-staff-stg，不碰正式站的 dist-*
BUILD_TARGET=member npx vite build
BUILD_TARGET=staff npx vite build
firebase deploy --only hosting --project redrock-staging-a35c --config firebase.staging.json
