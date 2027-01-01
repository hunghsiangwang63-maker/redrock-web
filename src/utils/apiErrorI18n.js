// ── 後端回應訊息的英日文翻譯（會員端／公開頁）──────────────────────────────────────
// 2026-12-03：後端各路由回傳的 `message` 只有中文，前端多處直接顯示（err.response.data.message）。
// 這裡不改後端：用「中文原文 → 英文／日文」對照表，在 memberClient／publicClient 的回應攔截器依語言替換。
// 對不到的訊息一律原樣顯示（安全 fallback），所以後端新增訊息時，要到這裡補一筆才會有英日文版。
// 含變數的訊息以 {0}、{1}… 當佔位（對應後端 ${...} 依序出現的位置），執行時轉成正規表示式比對並代入。
// 資料由後端訊息掃描產生（只收會員端可能看到的訊息；員工端專用訊息不收，維持中文）。
// 這個檔案很大，只在英／日文介面第一次需要時才動態載入（員工端不載入）。
const DATA = [
[
"請先到「個人資料」補填性別與生日（辦理山協會員用）",
"Please add your gender and birthday in \"Profile\" first (needed for the mountaineering association membership).",
"先に「プロフィール」で性別と生年月日を入力してください（山岳協会の会員手続き用）。"
],
[
"請確認個人資料（性別、生日、手機、Email）無誤後再送出；若頁面是舊的，請重新整理",
"Please confirm your personal information (gender, birthday, phone, email) before submitting. If this page is outdated, please refresh.",
"個人情報（性別・生年月日・電話・メール）をご確認のうえ送信してください。ページが古い場合は再読み込みしてください。"
],
[
"登入已失效（密碼已變更或已登出所有裝置），請重新登入",
"Your session has expired (password changed or signed out of all devices). Please sign in again.",
"ログインの有効期限が切れました（パスワード変更またはすべての端末からのログアウト）。もう一度ログインしてください。"
],
[
"已登出所有其他裝置",
"Signed out of all other devices",
"他のすべての端末からログアウトしました"
],
[
"此帳號尚未設定密碼，請先使用「忘記密碼」設定",
"This account has no password yet. Please use “Forgot password” to set one.",
"このアカウントにはまだパスワードが設定されていません。「パスワードを忘れた場合」から設定してください。"
],
[
"QR Code 不存在",
"QR code not found",
"QRコードが見つかりません"
],
[
"QR Code 已過期",
"QR code has expired",
"QRコードの有効期限が切れています"
],
[
"QR Code 狀態為 {0}，無法確認",
"QR code status is {0}; it cannot be confirmed",
"QRコードの状態が{0}のため、確認できません"
],
[
"{0} 尚未支援自動線上退款",
"Automatic online refunds are not supported for {0} yet",
"{0}は自動オンライン返金にまだ対応していません"
],
[
"{0} 已報名此賽事",
"{0} has already registered for this competition",
"{0}さんはすでにこの大会に申し込み済みです"
],
[
"{0} 已接受你的票券移轉",
"{0} accepted your ticket transfer",
"{0}さんがチケットの譲渡を受け取りました"
],
[
"{0} 年度已申請過",
"You have already applied for {0}",
"{0}はすでに申請済みです"
],
[
"{0} 拒絕了你的票券移轉",
"{0} declined your ticket transfer",
"{0}さんがチケットの譲渡を辞退しました"
],
[
"{0}抱石墊常態 {1} 張，該期間已預約 {2} 張（剩 {3} 張），本次需 {4} 張已超過可立即借用的數量。需更多請於 {5} 天前預約（借出日最早 {6}），或減少數量／改選其他日期。",
"{0} crash pads: standard stock is {1}; {2} are already booked for this period ({3} left). You need {4}, which is more than can be borrowed right away. To borrow more, please book at least {5} days ahead (earliest pickup date: {6}), or reduce the quantity / choose other dates.",
"{0}のクラッシュパッド：通常在庫は{1}枚で、この期間はすでに{2}枚が予約済みです（残り{3}枚）。今回は{4}枚必要なため、すぐに借りられる枚数を超えています。さらに必要な場合は{5}日前までにご予約ください（貸出日は最短{6}）。または数量を減らす／別の日程をお選びください。"
],
[
"{0}目前僅 {1} 提供",
"{0} is currently available only at {1}",
"{0}は現在{1}のみで提供しています"
],
[
"一次最多移轉 {0} 張",
"You can transfer at most {0} at a time",
"一度に譲渡できるのは最大{0}回までです"
],
[
"不可補課至原課程，請選同班別其他梯次或同補課類型的課程",
"Makeup into the original course is not allowed. Please choose another cohort of the same class or a course of the same makeup type.",
"元のコースへの振替はできません。同じクラスの別の期、または同じ振替タイプのコースをお選びください。"
],
[
"不支援的付款方式",
"Unsupported payment method",
"未対応のお支払い方法です"
],
[
"不能移轉給自己",
"You cannot transfer to yourself",
"ご自身には譲渡できません"
],
[
"不能轉讓給自己",
"You cannot assign to yourself",
"ご自身には譲渡できません"
],
[
"今日已於 {0} 完成入場，如需重新入場請先取消",
"You already entered at {0} today. To enter again, please cancel the previous entry first.",
"本日はすでに{0}に入場済みです。再入場する場合は、先に前回の入場を取り消してください。"
],
[
"付款方式不正確",
"Invalid payment method",
"お支払い方法が正しくありません"
],
[
"付款方式須為現金或轉帳",
"Payment method must be cash or bank transfer",
"お支払い方法は現金または銀行振込のみです"
],
[
"你已在此場次名單中，無需補課",
"You are already on this session's roster; no makeup is needed",
"すでにこの回の名簿に入っているため、振替は不要です"
],
[
"僅支援 JPG / PNG / WEBP / PDF",
"Only JPG / PNG / WEBP / PDF files are supported",
"JPG / PNG / WEBP / PDF のみ対応しています"
],
[
"僅會員可使用",
"Members only",
"会員のみご利用いただけます"
],
[
"僅能取消待測預約",
"Only pending test bookings can be cancelled",
"受付中のテスト予約のみキャンセルできます"
],
[
"僅能改期至同館場次",
"You can only reschedule to a session at the same gym",
"同じジムの回にのみ日程変更できます"
],
[
"僅限已確認的報名",
"Confirmed registrations only",
"確定済みの申し込みのみ対象です"
],
[
"優惠卡已過期",
"This discount card has expired",
"この割引券は有効期限が切れています"
],
[
"優惠卡次數已用完",
"This discount card has no uses left",
"この割引券は使用回数が残っていません"
],
[
"優惠卡購買成功",
"Discount card purchased",
"割引券を購入しました"
],
[
"優惠卡轉入成功",
"Discount card transferred in",
"割引券を移行しました"
],
[
"兒童不適用折扣券，無法購買",
"Discount cards are not available for children and cannot be purchased",
"割引券は子どもには適用されないため、購入できません"
],
[
"入場失敗",
"Entry failed",
"入場に失敗しました"
],
[
"入場成功",
"Entry successful",
"入場しました"
],
[
"入場登記成功",
"Entry recorded",
"入場を記録しました"
],
[
"入場線上付款目前未開放，請至櫃檯付款",
"Online payment for entry is currently unavailable. Please pay at the front desk.",
"入場のオンライン決済は現在ご利用いただけません。フロントでお支払いください。"
],
[
"兩份文件皆已完成簽署",
"Both documents have been signed",
"2通の書類とも署名済みです"
],
[
"兩館抱石墊合計僅 {0} 張，該期間已被預約 {1} 張，最多還能再借 {2} 張（本次需 {3} 張），請減少數量或改選其他日期。",
"Across both gyms there are only {0} crash pads in total; {1} are already booked for this period, so at most {2} more can be borrowed (you need {3}). Please reduce the quantity or choose other dates.",
"両店舗合計でクラッシュパッドは{0}枚のみで、この期間はすでに{1}枚が予約されています。追加で借りられるのは最大{2}枚です（今回は{3}枚必要）。数量を減らすか、別の日程をお選びください。"
],
[
"分期付款已逾期，入場資格已暫停，請至櫃檯完成繳款",
"Your installment payment is overdue and entry is suspended. Please settle it at the front desk.",
"分割払いが期限を過ぎているため、入場資格が停止されています。フロントでお支払いください。"
],
[
"分期至少需要2期，否則請使用一般付款",
"Installments require at least 2 payments. Otherwise, please use regular payment.",
"分割払いは2回以上が必要です。それ以外は通常のお支払いをご利用ください。"
],
[
"剩餘次數不足（{0} 次）",
"Not enough uses remaining ({0} left)",
"残り回数が足りません（残り{0}回）"
],
[
"剩餘次數不足，目前只有 {0} 次",
"Not enough uses remaining; you currently have only {0}",
"残り回数が足りません。現在は{0}回のみです"
],
[
"卡別錯誤",
"Wrong card type",
"カードの種類が正しくありません"
],
[
"原組別已不存在，請重新報名",
"The original division no longer exists. Please register again.",
"元の部門が存在しなくなりました。もう一度お申し込みください。"
],
[
"參加人員最多 {0} 人",
"Up to {0} participants",
"参加者は最大{0}名です"
],
[
"友館折扣已取消，費用改回",
"The partner-gym discount was cancelled; the fee has been reverted",
"提携ジム割引が取り消され、料金が元に戻りました"
],
[
"友館折扣已核准",
"Partner-gym discount approved",
"提携ジム割引が承認されました"
],
[
"只能上傳圖片檔",
"Only image files can be uploaded",
"画像ファイルのみアップロードできます"
],
[
"只能代替自己的子會員簽署",
"You can only sign on behalf of your own family members",
"ご自身のファミリーメンバーの代わりにのみ署名できます"
],
[
"只能修改自己或子會員的報名",
"You can only edit registrations for yourself or your family members",
"ご自身またはファミリーメンバーの申し込みのみ変更できます"
],
[
"只能升級自己的家庭成員",
"You can only upgrade your own family members",
"ご自身のファミリーメンバーのみアップグレードできます"
],
[
"只能取得自己或子會員的報到 QR",
"You can only get check-in QR codes for yourself or your family members",
"ご自身またはファミリーメンバーのチェックインQRのみ取得できます"
],
[
"只能取消自己或子女的排測",
"You can only cancel test bookings for yourself or your children",
"ご自身またはお子さまのテスト予約のみキャンセルできます"
],
[
"只能取消自己送出的移轉",
"You can only cancel transfers you sent",
"ご自身が送った譲渡のみ取り消せます"
],
[
"只能回報自己或子女的分期繳款",
"You can only report installment payments for yourself or your children",
"ご自身またはお子さまの分割払いのみ報告できます"
],
[
"只能接收給自己的移轉",
"You can only accept transfers addressed to you",
"ご自身宛ての譲渡のみ受け取れます"
],
[
"只能操作自己或子會員的報名",
"You can only manage registrations for yourself or your family members",
"ご自身またはファミリーメンバーの申し込みのみ操作できます"
],
[
"只能查看自己或子會員",
"You can only view yourself or your family members",
"ご自身またはファミリーメンバーのみ閲覧できます"
],
[
"只能查看自己或子會員的同意書",
"You can only view consent forms for yourself or your family members",
"ご自身またはファミリーメンバーの同意書のみ閲覧できます"
],
[
"只能查看自己或子會員的報名紀錄",
"You can only view registration records for yourself or your family members",
"ご自身またはファミリーメンバーの申し込み記録のみ閲覧できます"
],
[
"只能查看自己或子會員的聲明書",
"You can only view waivers for yourself or your family members",
"ご自身またはファミリーメンバーの同意書のみ閲覧できます"
],
[
"只能查看自己的申請",
"You can only view your own requests",
"ご自身の申請のみ閲覧できます"
],
[
"只能查詢自己或自己子會員的入場資格",
"You can only check entry eligibility for yourself or your family members",
"ご自身またはファミリーメンバーの入場資格のみ確認できます"
],
[
"只能為自己或子女安排墜落測驗",
"You can only arrange fall tests for yourself or your children",
"ご自身またはお子さまの墜落テストのみ予約できます"
],
[
"只能為自己或子會員操作",
"You can only act for yourself or your family members",
"ご自身またはファミリーメンバーの操作のみ可能です"
],
[
"只能為自己或子會員的報名補簽",
"You can only complete signatures for registrations of yourself or your family members",
"ご自身またはファミリーメンバーの申し込みへの追加署名のみ可能です"
],
[
"只能為自己或自己子會員產生入場 QR",
"You can only generate entry QR codes for yourself or your family members",
"ご自身またはファミリーメンバーの入場QRのみ発行できます"
],
[
"只能為自己或自己子會員的入場紀錄補租器材",
"You can only add equipment rentals to entry records of yourself or your family members",
"ご自身またはファミリーメンバーの入場記録にのみ器材レンタルを追加できます"
],
[
"只能為自己或自己的子會員報名試上",
"You can only register for a trial for yourself or your family members",
"ご自身またはファミリーメンバーの体験参加のみ申し込めます"
],
[
"只能為自己的入場紀錄補租器材",
"You can only add equipment rentals to your own entry record",
"ご自身の入場記録にのみ器材レンタルを追加できます"
],
[
"只能為自己的定期票申請",
"You can only apply for your own pass",
"ご自身の定期券のみ申請できます"
],
[
"只能簽署自己或子會員的文件",
"You can only sign documents for yourself or your family members",
"ご自身またはファミリーメンバーの書類のみ署名できます"
],
[
"只能簽署自己或子會員的聲明書",
"You can only sign waivers for yourself or your family members",
"ご自身またはファミリーメンバーの同意書のみ署名できます"
],
[
"只能關閉自己或子會員的通知",
"You can only dismiss notifications for yourself or your family members",
"ご自身またはファミリーメンバーの通知のみ閉じられます"
],
[
"單一證明文件請小於 2MB",
"Each proof file must be under 2MB",
"証明書類は1ファイルあたり2MB未満にしてください"
],
[
"單次入場券已過期",
"This single-entry ticket has expired",
"この単日入場券は有効期限が切れています"
],
[
"單次入場券無效",
"Invalid single-entry ticket",
"無効な単日入場券です"
],
[
"單次入場券無效或已使用",
"The single-entry ticket is invalid or already used",
"単日入場券が無効、または使用済みです"
],
[
"單次入場券轉移成功",
"Single-entry ticket transferred",
"単日入場券を譲渡しました"
],
[
"單次移轉最多 {0} 次",
"At most {0} per transfer",
"1回の譲渡は最大{0}回までです"
],
[
"器材已取件或已結案，無法修改",
"The equipment has been picked up or the request is closed; it cannot be edited",
"器材はすでに受け取り済み、または完了しているため変更できません"
],
[
"器材已取件或已結案，無法取消（請洽櫃檯辦理歸還）",
"The equipment has been picked up or the request is closed; it cannot be cancelled (please contact the front desk to return it)",
"器材はすでに受け取り済み、または完了しているためキャンセルできません（返却はフロントにご相談ください）"
],
[
"報名尚未開始",
"Registration has not opened yet",
"受付はまだ開始していません"
],
[
"報名成功！請於期限內完成匯款，之後若在 app.redrocktaiwan.com 註冊會員（用同一支電話），此報名會自動歸入您的帳號。",
"Registration received! Please complete the transfer before the deadline. If you later register as a member at app.redrocktaiwan.com (using the same phone number), this registration will be linked to your account automatically.",
"お申し込みを受け付けました！期限内にお振り込みを完了してください。のちに app.redrocktaiwan.com で同じ電話番号で会員登録すると、この申し込みは自動的にアカウントに紐づきます。"
],
[
"報名期限已截止",
"The registration deadline has passed",
"受付期限を過ぎました"
],
[
"報名紀錄與提供的會員/課程不符",
"The registration record does not match the member/course provided",
"申し込み記録が、指定された会員／コースと一致しません"
],
[
"報名資料已更新，已寄送異動通知",
"Registration updated; a change notice has been sent",
"申し込み情報を更新し、変更通知を送信しました"
],
[
"報名資料已更新，請等待館方確認",
"Registration updated. Please wait for the gym to confirm.",
"申し込み情報を更新しました。ジムの確認をお待ちください。"
],
[
"場館不存在",
"Gym not found",
"ジムが見つかりません"
],
[
"如此 Email 有對應帳號，重設連結已發送",
"If an account exists for this email, a reset link has been sent",
"このメールアドレスのアカウントが存在する場合、再設定リンクを送信しました"
],
[
"子會員建立成功",
"Family member created",
"ファミリーメンバーを追加しました"
],
[
"定期票種無效",
"Invalid pass type",
"無効な定期券の種類です"
],
[
"定期票種無效或已停用",
"Invalid or disabled pass type",
"無効または停止中の定期券の種類です"
],
[
"家庭成員僅限未滿 18 歲，滿 18 歲請註冊正式會員",
"Family members must be under 18. Anyone 18 or older should register as a regular member.",
"ファミリーメンバーは18歳未満に限ります。18歳以上の方は正式な会員として登録してください。"
],
[
"寄送失敗：",
"Sending failed: ",
"送信に失敗しました："
],
[
"寄送失敗：{0}",
"Sending failed: {0}",
"送信に失敗しました：{0}"
],
[
"密碼已更新",
"Password updated",
"パスワードを更新しました"
],
[
"密碼已變更，請重新登入",
"Password changed. Please log in again.",
"パスワードが変更されました。もう一度ログインしてください。"
],
[
"密碼已重設，請重新登入",
"Password reset. Please log in again.",
"パスワードを再設定しました。もう一度ログインしてください。"
],
[
"密碼錯誤已達 {0} 次，帳號鎖定 {1} 分鐘",
"Wrong password {0} times. Your account is locked for {1} minutes.",
"パスワードの誤りが{0}回に達しました。アカウントは{1}分間ロックされます。"
],
[
"密碼錯誤次數過多，帳號已鎖定，請 {0} 分鐘後再試",
"Too many wrong passwords. Your account is locked; please try again in {0} minutes.",
"パスワードの誤りが多すぎるため、アカウントがロックされました。{0}分後にもう一度お試しください。"
],
[
"密碼錯誤次數過多，帳號鎖定 {0} 分鐘",
"Too many wrong passwords. Your account is locked for {0} minutes.",
"パスワードの誤りが多すぎます。アカウントを{0}分間ロックしました。"
],
[
"審核通過，入場券已啟用",
"Approved; your entry ticket is now active",
"承認されました。入場券が有効になりました"
],
[
"對同一個人最多可以送 {0} 張感謝卡片",
"You can send at most {0} thank-you cards to the same person",
"同じ相手に送れる感謝カードは最大{0}枚です"
],
[
"尚未到可續約時間（到期前14天內），或此票種不支援續約",
"Not yet time to renew (within 14 days of expiry), or this pass type does not support renewal",
"更新可能な時期ではありません（有効期限の14日前以内）。またはこの定期券は更新に対応していません"
],
[
"尚未到可續約期間（到期前 14 天開放）",
"Not yet within the renewal period (opens 14 days before expiry)",
"更新可能期間ではありません（有効期限の14日前から受付）"
],
[
"尚未完成墜落測驗同意書或測驗",
"The fall test consent form or test has not been completed",
"墜落テスト同意書またはテストが完了していません"
],
[
"尚未完成簽署（可能等待家長簽署中），無法推送",
"Signing is not complete (possibly waiting for a guardian's signature), so it cannot be sent",
"署名が完了していません（保護者の署名待ちの可能性があります）。送信できません"
],
[
"尚未完成簽署（未成年待法定代理人簽署）",
"Signing is not complete (a minor awaiting the legal guardian's signature)",
"署名が完了していません（未成年のため法定代理人の署名待ちです）"
],
[
"尚未簽署墜落測驗同意書",
"The fall test consent form has not been signed",
"墜落テスト同意書に署名されていません"
],
[
"尚未簽署聲明書",
"The waiver has not been signed",
"同意書に署名されていません"
],
[
"工作坊活動不提供請假功能",
"Workshops do not offer leave",
"ワークショップでは欠席申請はできません"
],
[
"已使用 {0} 張補課券（含補課 {1} 堂、抵比賽報名 {2} 張）、取消此請假後補課額度只剩 {3} 張，請先取消一堂補課{4}再取消請假（補課已上過、比賽已舉行則無法取消）",
"You have used {0} makeup credits ({1} makeup sessions, {2} competition registrations). If you cancel this leave, only {3} makeup credits would remain, so please cancel one makeup session{4} before cancelling the leave (makeups already attended or competitions already held cannot be cancelled)",
"振替券を{0}枚使用済みです（振替{1}回、大会申し込み{2}枚）。この欠席を取り消すと振替可能数が{3}枚になるため、先に振替を1回{4}キャンセルしてから欠席を取り消してください（受講済みの振替や開催済みの大会は取り消せません）"
],
[
"已取消候補",
"Waitlist cancelled",
"キャンセル待ちを取り消しました"
],
[
"已取消報名，名額已釋出",
"Registration cancelled; your spot has been released",
"申し込みを取り消し、枠を解放しました"
],
[
"已取消排測",
"Test booking cancelled",
"テスト予約を取り消しました"
],
[
"已取消移轉，次數已回沖",
"Transfer cancelled; the uses have been returned",
"譲渡を取り消し、回数を戻しました"
],
[
"已取消補課，補課資格已退回，可重新選擇場次",
"Makeup cancelled; your makeup credit has been returned. You can choose another session.",
"振替を取り消し、振替資格を戻しました。別の回を選び直せます。"
],
[
"已取消請假（目前可補課 {0} 次；已預約的補課不受影響）",
"Leave cancelled ({0} makeup credits currently available; booked makeups are not affected)",
"欠席を取り消しました（現在の振替可能回数：{0}回。予約済みの振替には影響しません）"
],
[
"已安排墜落測驗，請至現場由工作人員進行測驗",
"Fall test arranged. Please come to the gym for a staff-conducted test.",
"墜落テストを予約しました。ジムでスタッフによるテストを受けてください。"
],
[
"已完成付款，請改用「申請退費」",
"Payment already completed. Please use “Request refund” instead.",
"すでにお支払い済みです。「返金を申請」をご利用ください。"
],
[
"已完成簽署",
"Signing completed",
"署名が完了しました"
],
[
"已拒絕移轉",
"Transfer declined",
"譲渡を辞退しました"
],
[
"已接收，次數已入卡",
"Received; the uses have been added to your card",
"受け取りました。回数をカードに追加しました"
],
[
"已提交，等待工作人員確認收款",
"Submitted; waiting for staff to confirm payment",
"送信しました。スタッフの入金確認をお待ちください"
],
[
"已是此場次",
"Already in this session",
"すでにこの回です"
],
[
"已更新",
"Updated",
"更新しました"
],
[
"已更新申請（租金 NT${0} + 押金 NT${1}）",
"Request updated (rental NT${0} + deposit NT${1})",
"申請を更新しました（レンタル料 NT${0}＋保証金 NT${1}）"
],
[
"已更新預約日期/時段",
"Booking date/time updated",
"予約の日付・時間帯を更新しました"
],
[
"已有待測預約",
"You already have a pending test booking",
"すでに受付中のテスト予約があります"
],
[
"已略過安排墜落測驗（入場前仍需通過測驗）",
"Fall test booking skipped (you still need to pass the test before entering)",
"墜落テストの予約をスキップしました（入場前にテストへの合格が必要です）"
],
[
"已確認收款",
"Payment confirmed",
"入金を確認しました"
],
[
"已繳費之預約取消需填寫退款帳號（銀行代碼＋帳號）",
"To cancel a paid booking, please enter a refund account (bank code + account number)",
"お支払い済みの予約をキャンセルするには、返金口座（銀行コード＋口座番号）の入力が必要です"
],
[
"已設定本人不入場（僅建立家庭成員資料）",
"Set to “not entering myself” (only the family member profile was created)",
"本人は入場しない設定にしました（ファミリーメンバー情報のみ作成）"
],
[
"已超過24小時審核期限，入場券已自動取消",
"The 24-hour review period has passed; the entry ticket was cancelled automatically",
"24時間の審査期限を過ぎたため、入場券は自動的に取り消されました"
],
[
"已超過24小時審核期限，此批票券已自動取消",
"The 24-hour review period has passed; this batch of tickets was cancelled automatically",
"24時間の審査期限を過ぎたため、このチケットはまとめて自動的に取り消されました"
],
[
"已退回，報名者需重新填寫繳費資訊",
"Returned; please re-enter your payment details",
"差し戻されました。お支払い情報を入力し直してください"
],
[
"已退回，會員可重新上傳轉帳",
"Returned; you can re-upload your transfer details",
"差し戻されました。振込情報を再アップロードできます"
],
[
"已退款，票券已作廢",
"Refunded; the ticket has been voided",
"返金済みで、チケットは無効になりました"
],
[
"已送出移轉 {0} 次給 {1}，待對方於會員 App 接收（24 小時內未接收將自動回沖）",
"Transferred {0} to {1}; waiting for them to accept in the member app (the transfer is reversed automatically if not accepted within 24 hours)",
"{1}さんに{0}回の譲渡を送信しました。相手が会員アプリで受け取るのをお待ちください（24時間以内に受け取られない場合は自動的に戻されます）"
],
[
"已通過墜落測驗，無需安排",
"You have already passed the fall test; no booking is needed",
"墜落テストにはすでに合格しているため、予約は不要です"
],
[
"已選擇付款方式",
"Payment method selected",
"お支払い方法を選択しました"
],
[
"已選擇現金付款，請至櫃檯繳費，工作人員將為您確認",
"Cash payment selected. Please pay at the front desk; staff will confirm it for you.",
"現金払いを選択しました。フロントでお支払いください。スタッフが確認します。"
],
[
"已重啟本人入場文件簽署",
"Signing of your own entry documents has been reopened",
"本人の入場書類の署名を再開しました"
],
[
"已重新發送法定代理人簽名連結",
"The legal guardian signing link has been resent",
"法定代理人の署名リンクを再送しました"
],
[
"帳號尚未完成 Email 驗證，請至信箱點擊驗證連結後再登入（可要求重新寄送）",
"Your email has not been verified. Please click the verification link in your inbox before logging in (you can request it to be resent).",
"メールアドレスの認証が完了していません。受信箱の認証リンクをクリックしてからログインしてください（再送も依頼できます）。"
],
[
"帳號已停用",
"This account has been disabled",
"このアカウントは停止されています"
],
[
"帳號或密碼錯誤",
"Incorrect account or password",
"アカウントまたはパスワードが正しくありません"
],
[
"帳號或密碼錯誤（剩餘 {0} 次）",
"Incorrect account or password ({0} attempts left)",
"アカウントまたはパスワードが正しくありません（残り{0}回）"
],
[
"您已報名此場次",
"You have already registered for this session",
"すでにこの回に申し込み済みです"
],
[
"您已有此賽事的有效報名",
"You already have an active registration for this competition",
"すでにこの大会に有効な申し込みがあります"
],
[
"您沒有執行此操作的權限",
"You do not have permission to do this",
"この操作を行う権限がありません"
],
[
"感謝卡片目前未開放",
"Thank-you cards are not open right now",
"感謝カードは現在ご利用いただけません"
],
[
"批次移轉僅支援單次入場券",
"Batch transfer supports single-entry tickets only",
"一括譲渡は単日入場券のみ対応しています"
],
[
"找不到付款單",
"Payment order not found",
"支払い伝票が見つかりません"
],
[
"找不到入場券",
"Entry ticket not found",
"入場券が見つかりません"
],
[
"找不到入場紀錄",
"Entry record not found",
"入場記録が見つかりません"
],
[
"找不到分期計畫",
"Installment plan not found",
"分割払いプランが見つかりません"
],
[
"找不到卡片",
"Card not found",
"カードが見つかりません"
],
[
"找不到原始付款紀錄",
"Original payment record not found",
"元の支払い記録が見つかりません"
],
[
"找不到受贈會員",
"Recipient member not found",
"受け取り会員が見つかりません"
],
[
"找不到報名",
"Registration not found",
"申し込みが見つかりません"
],
[
"找不到報名紀錄",
"Registration record not found",
"申し込み記録が見つかりません"
],
[
"找不到報名記錄",
"Registration record not found",
"申し込み記録が見つかりません"
],
[
"找不到場次",
"Session not found",
"回（セッション）が見つかりません"
],
[
"找不到定期票",
"Pass not found",
"定期券が見つかりません"
],
[
"找不到對應的定期票",
"The matching pass was not found",
"該当する定期券が見つかりません"
],
[
"找不到對應賽事",
"The matching competition was not found",
"該当する大会が見つかりません"
],
[
"找不到指定的場館",
"The specified gym was not found",
"指定されたジムが見つかりません"
],
[
"找不到指定的收件會員",
"The specified recipient member was not found",
"指定された受取会員が見つかりません"
],
[
"找不到指定的會員",
"The specified member was not found",
"指定された会員が見つかりません"
],
[
"找不到新場次",
"The new session was not found",
"新しい回が見つかりません"
],
[
"找不到會員",
"Member not found",
"会員が見つかりません"
],
[
"找不到會員資料",
"Member record not found",
"会員情報が見つかりません"
],
[
"找不到會員，無法綁定優惠卡",
"Member not found; the discount card cannot be linked",
"会員が見つからないため、割引券を紐づけられません"
],
[
"找不到會員，無法綁定黑卡",
"Member not found; the black card cannot be linked",
"会員が見つからないため、ブラックカードを紐づけられません"
],
[
"找不到有效的報名記錄",
"No valid registration record found",
"有効な申し込み記録が見つかりません"
],
[
"找不到此入場紀錄",
"This entry record was not found",
"この入場記録が見つかりません"
],
[
"找不到此分期計畫",
"This installment plan was not found",
"この分割払いプランが見つかりません"
],
[
"找不到此報名紀錄",
"This registration record was not found",
"この申し込み記録が見つかりません"
],
[
"找不到此場次",
"This session was not found",
"この回が見つかりません"
],
[
"找不到此定期票",
"This pass was not found",
"この定期券が見つかりません"
],
[
"找不到此手機號碼的會員",
"No member found for this phone number",
"この電話番号の会員が見つかりません"
],
[
"找不到此會員",
"This member was not found",
"この会員が見つかりません"
],
[
"找不到此期數",
"This installment was not found",
"この回の分割払いが見つかりません"
],
[
"找不到此班別",
"This class was not found",
"このクラスが見つかりません"
],
[
"找不到此申請",
"This request was not found",
"この申請が見つかりません"
],
[
"找不到此移轉",
"This transfer was not found",
"この譲渡が見つかりません"
],
[
"找不到此筆續約付款紀錄",
"This renewal payment record was not found",
"この更新の支払い記録が見つかりません"
],
[
"找不到此補租請求或已逾期",
"This add-on rental request was not found or has expired",
"この追加レンタルの依頼が見つからないか、期限切れです"
],
[
"找不到此課程",
"This course was not found",
"このコースが見つかりません"
],
[
"找不到此賽事",
"This competition was not found",
"この大会が見つかりません"
],
[
"找不到此預約",
"This booking was not found",
"この予約が見つかりません"
],
[
"找不到此黑卡",
"This black card was not found",
"このブラックカードが見つかりません"
],
[
"找不到租借申請",
"Rental request not found",
"レンタルの申請が見つかりません"
],
[
"找不到租借紀錄",
"Rental record not found",
"レンタルの記録が見つかりません"
],
[
"找不到補租紀錄",
"Add-on rental record not found",
"追加レンタルの記録が見つかりません"
],
[
"找不到試上場次",
"Trial session not found",
"体験参加の回が見つかりません"
],
[
"找不到課程",
"Course not found",
"コースが見つかりません"
],
[
"找不到賽事",
"Competition not found",
"大会が見つかりません"
],
[
"找不到轉讓對象會員（{0}），請確認電話號碼",
"The member to transfer to ({0}) was not found. Please check the phone number.",
"譲渡先の会員（{0}）が見つかりません。電話番号をご確認ください。"
],
[
"找不到轉讓對象會員，請確認",
"The member to transfer to was not found. Please check.",
"譲渡先の会員が見つかりません。ご確認ください。"
],
[
"找不到這張卡片",
"This card was not found",
"このカードが見つかりません"
],
[
"找不到預約記錄",
"Booking record not found",
"予約記録が見つかりません"
],
[
"找不到體驗預約",
"Experience booking not found",
"体験予約が見つかりません"
],
[
"押金 NT${0} 已退回，租借結案",
"Deposit NT${0} refunded; the rental is closed",
"保証金 NT${0} を返却し、レンタルを完了しました"
],
[
"押金已退回",
"Deposit refunded",
"保証金を返却しました"
],
[
"指定的收件會員與手機號碼不符",
"The specified recipient does not match the phone number",
"指定された受取会員と電話番号が一致しません"
],
[
"新場次試上費不同，請取消後重新報名",
"The new session has a different trial fee. Please cancel and register again.",
"新しい回は体験参加費が異なります。キャンセルして申し込み直してください。"
],
[
"新場次需晚於今天",
"The new session must be after today",
"新しい回は今日より後でなければなりません"
],
[
"新密碼不可與目前密碼相同",
"The new password must be different from the current one",
"新しいパスワードは現在のものと異なる必要があります"
],
[
"新日期需晚於今天",
"The new date must be after today",
"新しい日付は今日より後でなければなりません"
],
[
"暫停中的課程請先恢復再申請轉讓",
"A paused course must be resumed before requesting a transfer",
"一時停止中のコースは、再開してから譲渡を申請してください"
],
[
"暫停中的課程請先恢復再申請退費",
"A paused course must be resumed before requesting a refund",
"一時停止中のコースは、再開してから返金を申請してください"
],
[
"暱稱最多 10 個字",
"Nicknames can be up to 10 characters",
"ニックネームは10文字までです"
],
[
"更新成功",
"Updated successfully",
"更新しました"
],
[
"最多可新增 5 位家庭成員",
"You can add up to 5 family members",
"ファミリーメンバーは最大5名まで追加できます"
],
[
"會員不存在",
"Member does not exist",
"会員が存在しません"
],
[
"會員建立成功",
"Member created",
"会員を作成しました"
],
[
"月份格式不正確（YYYY-MM）",
"Invalid month format (YYYY-MM)",
"月の形式が正しくありません（YYYY-MM）"
],
[
"未成年會員需提供法定代理人 Email",
"Minor members must provide a legal guardian's email",
"未成年の会員は法定代理人のメールアドレスが必要です"
],
[
"未滿 13 歲無法接受點數轉移",
"Members under 13 cannot receive point transfers",
"13歳未満の方はポイントの譲渡を受け取れません"
],
[
"未滿 13 歲無法接收定期票轉讓",
"Members under 13 cannot receive pass transfers",
"13歳未満の方は定期券の譲渡を受け取れません"
],
[
"未滿 13 歲無法接收課程轉讓",
"Members under 13 cannot receive course transfers",
"13歳未満の方はコースの譲渡を受け取れません"
],
[
"未滿 13 歲無法購買定期票",
"Members under 13 cannot buy passes",
"13歳未満の方は定期券を購入できません"
],
[
"未滿 18 歲需填寫家長姓名、電話與關係",
"Under 18: please enter the parent/guardian's name, phone and relationship",
"18歳未満の場合、保護者の氏名・電話番号・続柄が必要です"
],
[
"未滿 18 歲需填寫法定代理人姓名",
"Under 18: the legal guardian's name is required",
"18歳未満の場合、法定代理人の氏名が必要です"
],
[
"未滿 18 歲需填寫法定代理人電話",
"Under 18: the legal guardian's phone number is required",
"18歳未満の場合、法定代理人の電話番号が必要です"
],
[
"未滿 18 歲需填寫與法定代理人的關係",
"Under 18: the relationship to the legal guardian is required",
"18歳未満の場合、法定代理人との続柄が必要です"
],
[
"未滿 18 歲需法定代理人簽名",
"Under 18: the legal guardian's signature is required",
"18歳未満の場合、法定代理人の署名が必要です"
],
[
"未滿 4 歲無法報名課程",
"Children under 4 cannot register for courses",
"4歳未満の方はコースに申し込めません"
],
[
"未滿 4 歲無法報名課程/體驗",
"Children under 4 cannot register for courses or experience classes",
"4歳未満の方はコースまたは体験クラスに申し込めません"
],
[
"未滿 4 歲無法報名體驗",
"Children under 4 cannot register for experience classes",
"4歳未満の方は体験クラスに申し込めません"
],
[
"生日格式不正確",
"Invalid birthday format",
"生年月日の形式が正しくありません"
],
[
"生日不可晚於今天",
"Birthday cannot be in the future",
"生年月日に未来の日付は指定できません"
],
[
"未滿 4 歲無法成為會員",
"Children under 4 cannot become members",
"4歳未満の方は会員になれません"
],
[
"查無候補紀錄",
"No waitlist record found",
"キャンセル待ちの記録が見つかりません"
],
[
"查無此 QR Code",
"QR code not found",
"このQRコードが見つかりません"
],
[
"查無此報名紀錄",
"Registration record not found",
"この申し込み記録が見つかりません"
],
[
"查無此學員報名",
"No registration found for this student",
"この受講生の申し込みが見つかりません"
],
[
"查無此提問",
"Inquiry not found",
"この問い合わせが見つかりません"
],
[
"查無此會員",
"Member not found",
"会員が見つかりません"
],
[
"查無此會員，姓名／暱稱需輸入完整；也可改用手機號碼",
"No such member found. Enter the full name/nickname, or search by phone number instead.",
"該当する会員が見つかりません。氏名／ニックネームは完全に入力するか、電話番号でお探しください。"
],
[
"查無此會員，請確認手機號碼",
"No such member found. Please check the phone number.",
"該当する会員が見つかりません。電話番号をご確認ください。"
],
[
"查無此票券",
"Ticket not found",
"このチケットが見つかりません"
],
[
"查無此訊息",
"Message not found",
"このメッセージが見つかりません"
],
[
"查無此課程",
"Course not found",
"このコースが見つかりません"
],
[
"查無此賽事",
"Competition not found",
"この大会が見つかりません"
],
[
"查無此轉帳紀錄",
"Transfer record not found",
"この振込記録が見つかりません"
],
[
"查無此電話",
"No record for this phone number",
"この電話番号の記録が見つかりません"
],
[
"查無此預約",
"Booking not found",
"この予約が見つかりません"
],
[
"查無課程：{0}",
"Course not found: {0}",
"コースが見つかりません：{0}"
],
[
"查詢太頻繁，請稍後再試",
"Too many lookups. Please try again later.",
"検索が多すぎます。しばらくしてからお試しください。"
],
[
"權限不足",
"Insufficient permissions",
"権限がありません"
],
[
"欲改的組別已滿（含候補）",
"The division you want to switch to is full (including waitlist)",
"変更先の部門は満員です（キャンセル待ち含む）"
],
[
"此 QR Code 已使用",
"This QR code has already been used",
"このQRコードは使用済みです"
],
[
"此 QR Code 已取消",
"This QR code was cancelled",
"このQRコードは取り消されました"
],
[
"此 QR 為「{0}」入場碼，請至該館掃碼入場",
"This QR code is for {0}. Please scan it at that gym.",
"このQRコードは「{0}」用です。該当のジムでスキャンして入場してください。"
],
[
"此付款方式尚未開放",
"This payment method is not available yet",
"このお支払い方法はまだご利用いただけません"
],
[
"此優惠卡已停用",
"This discount card is disabled",
"この割引券は停止されています"
],
[
"此優惠卡已轉入過，無法重複轉入",
"This discount card has already been transferred in and cannot be added again",
"この割引券はすでに移行済みで、重複して移行できません"
],
[
"此優惠折扣券無效、已用完或不屬於此會員",
"This discount card is invalid, used up, or does not belong to this member",
"この割引券は無効、使い切り、またはこの会員のものではありません"
],
[
"此兒童賽尚未設定學員價／非學員價，請洽館方",
"This children's competition has no student/non-student price set yet. Please contact the gym.",
"この子ども大会には受講生／非受講生の料金がまだ設定されていません。ジムにお問い合わせください。"
],
[
"此入場券狀態不可轉移（需為已審核通過）",
"This ticket cannot be transferred in its current status (it must be approved)",
"このチケットは現在の状態では譲渡できません（承認済みである必要があります）"
],
[
"此入場已取消",
"This entry was cancelled",
"この入場は取り消されました"
],
[
"此入場已取消，無法更正付款方式",
"This entry was cancelled; the payment method cannot be corrected",
"この入場は取り消されたため、お支払い方法を訂正できません"
],
[
"此入場已完成付款",
"This entry has already been paid",
"この入場はお支払い済みです"
],
[
"此入場沒有續約款",
"This entry has no renewal payment",
"この入場には更新の支払いがありません"
],
[
"此入館身份不支援線上付款預購",
"This entry type does not support online prepayment",
"この入場区分はオンライン事前決済に対応していません"
],
[
"此入館身份無法線上付款",
"This entry type cannot be paid online",
"この入場区分はオンライン決済できません"
],
[
"此分期計畫已取消",
"This installment plan was cancelled",
"この分割払いプランは取り消されました"
],
[
"此分期計畫已結清，無需回報",
"This installment plan is fully paid; no report is needed",
"この分割払いプランは完済済みのため、報告は不要です"
],
[
"此功能僅限工作坊，週課請使用「申請退費／暫停」",
"This feature is for workshops only. For weekly courses, please use “Request refund / pause”.",
"この機能はワークショップ専用です。週間コースの場合は「返金／一時停止を申請」をご利用ください。"
],
[
"此卡片不屬於你",
"This card does not belong to you",
"このカードはあなたのものではありません"
],
[
"此卡片已使用完畢，無法轉入",
"This card is used up and cannot be transferred in",
"このカードは使い切りのため移行できません"
],
[
"此卡號不在已售出清冊內，請確認卡號是否正確",
"This card number is not in the sold-card list. Please check the number.",
"このカード番号は販売済みの名簿にありません。番号をご確認ください。"
],
[
"此卡號尚未售出，無法綁定",
"This card has not been sold yet and cannot be linked",
"このカード番号は未販売のため、紐づけできません"
],
[
"此卡號屬於{0}，非您選擇的卡別，請確認卡號或改用正確的綁定功能",
"This card number belongs to {0}, not the card type you selected. Please check the number or use the correct linking function.",
"このカード番号は{0}のものです。選択したカード種別ではありません。番号をご確認いただくか、正しい紐づけ機能をご利用ください。"
],
[
"此卡號已經綁定過，無法重複綁定",
"This card number is already linked and cannot be linked again",
"このカード番号はすでに紐づけ済みで、重複して紐づけできません"
],
[
"此單次入場券不屬於此會員",
"This single-entry ticket does not belong to this member",
"この単日入場券はこの会員のものではありません"
],
[
"此報名不是補課場次",
"This registration is not a makeup session",
"この申し込みは振替の回ではありません"
],
[
"此報名不需法定代理人簽署",
"This registration does not need a legal guardian's signature",
"この申し込みには法定代理人の署名は不要です"
],
[
"此報名並非暫停狀態",
"This registration is not paused",
"この申し込みは一時停止中ではありません"
],
[
"此報名並非請假狀態",
"This registration is not on leave",
"この申し込みは欠席状態ではありません"
],
[
"此報名已取消",
"This registration was cancelled",
"この申し込みは取り消されました"
],
[
"此報名已完成付款",
"This registration has already been paid",
"この申し込みはお支払い済みです"
],
[
"此報名已退回，正在等待會員修改",
"This registration was returned and is waiting for the member to edit it",
"この申し込みは差し戻されており、会員の修正待ちです"
],
[
"此報名未被退回，無法修改",
"This registration was not returned and cannot be edited",
"この申し込みは差し戻されていないため変更できません"
],
[
"此報名無需付款",
"This registration requires no payment",
"この申し込みはお支払い不要です"
],
[
"此報名狀態無法取消（候補請用取消候補）",
"This registration cannot be cancelled in its current status (use “Cancel waitlist” for waitlist spots)",
"この申し込みは現在の状態ではキャンセルできません（キャンセル待ちは「キャンセル待ちを取り消す」をご利用ください）"
],
[
"此報名狀態無法請假",
"Leave cannot be requested for this registration in its current status",
"この申し込みの現在の状態では欠席申請できません"
],
[
"此報名狀態無法選擇付款方式",
"A payment method cannot be chosen for this registration in its current status",
"この申し込みの現在の状態ではお支払い方法を選択できません"
],
[
"此報名的繳費狀態不可修改",
"The payment status of this registration cannot be changed",
"この申し込みの支払い状況は変更できません"
],
[
"此報名非正取（候補請先遞補）",
"This registration is not a confirmed spot (waitlist spots must be promoted first)",
"この申し込みは正規枠ではありません（キャンセル待ちは先に繰り上げが必要です）"
],
[
"此報名非逾期取消，無法重新報名",
"This registration was not cancelled for being overdue, so it cannot be re-registered",
"この申し込みは期限切れによる取り消しではないため、再申し込みできません"
],
[
"此場次已取消",
"This session was cancelled",
"この回は中止になりました"
],
[
"此場次已額滿",
"This session is full",
"この回は満員です"
],
[
"此場次正取與候補皆已額滿",
"This session's confirmed spots and waitlist are both full",
"この回は正規枠もキャンセル待ちも満員です"
],
[
"此學員不在這個場次的名單內",
"This student is not on this session's roster",
"この受講生はこの回の名簿に入っていません"
],
[
"此定期票不屬於此會員",
"This pass does not belong to this member",
"この定期券はこの会員のものではありません"
],
[
"此定期票已完成付款",
"This pass has already been paid",
"この定期券はお支払い済みです"
],
[
"此定期票非有效狀態，無法續約",
"This pass is not active and cannot be renewed",
"この定期券は有効ではないため、更新できません"
],
[
"此帳號 Email 已完成驗證，可直接登入",
"This account's email is already verified; you can log in directly",
"このアカウントのメールアドレスは認証済みです。そのままログインできます"
],
[
"此帳號尚未設定密碼，請用「忘記密碼」設定",
"This account has no password yet. Please use “Forgot password” to set one.",
"このアカウントにはまだパスワードが設定されていません。「パスワードを忘れた方」から設定してください。"
],
[
"此張定期票已使用過展延/退費/轉讓申請（三者擇一，限一次）",
"This pass has already used an extension/refund/transfer request (only one of the three, once)",
"この定期券はすでに延長／返金／譲渡の申請を使用しています（3つのうち1つ、1回限り）"
],
[
"此張定期票已有申請處理中，請等待審核結果",
"A request for this pass is already being processed. Please wait for the result.",
"この定期券にはすでに処理中の申請があります。結果をお待ちください。"
],
[
"此排測已處理",
"This test booking has already been handled",
"このテスト予約はすでに処理済みです"
],
[
"此提問對話已達上限",
"This inquiry thread has reached its limit",
"この問い合わせスレッドは上限に達しました"
],
[
"此提問對話已達上限，請另外提出新問題",
"This inquiry thread has reached its limit. Please submit a new question.",
"この問い合わせスレッドは上限に達しました。新しい質問として送信してください。"
],
[
"此會員並非子會員，無需升級",
"This member is not a family member; no upgrade needed",
"この会員はファミリーメンバーではないため、アップグレードは不要です"
],
[
"此會員今日已於 {0} 完成入場，如需重新入場請先取消先前那筆",
"This member already entered at {0} today. To enter again, please cancel the previous entry first.",
"この会員は本日すでに{0}に入場済みです。再入場する場合は、先に前回の入場を取り消してください。"
],
[
"此會員尚未簽署 Waiver",
"This member has not signed the waiver",
"この会員は同意書に署名していません"
],
[
"此會員尚未簽署墜落測驗同意書",
"This member has not signed the fall test consent form",
"この会員は墜落テスト同意書に署名していません"
],
[
"此會員已在該場次名單中",
"This member is already on that session's roster",
"この会員はすでにその回の名簿に入っています"
],
[
"此期已確認收款，無需重複回報",
"This installment's payment has already been confirmed; no need to report again",
"この回の入金はすでに確認済みのため、再度の報告は不要です"
],
[
"此期已繳款",
"This installment has already been paid",
"この回はすでにお支払い済みです"
],
[
"此期已繳款，無需重複操作",
"This installment has already been paid; no further action is needed",
"この回はお支払い済みのため、操作は不要です"
],
[
"此為「{0}」的補租請求，請至該館掃碼確認",
"This is an add-on rental request for {0}. Please scan it at that gym to confirm.",
"これは「{0}」の追加レンタルの依頼です。該当のジムでスキャンして確認してください。"
],
[
"此為單館定期票，僅限適用場館續約",
"This is a single-gym pass; it can only be renewed at its gym",
"これは単一店舗の定期券です。対象の店舗でのみ更新できます"
],
[
"此為單館定期票，僅限適用場館購買入場",
"This is a single-gym pass; it can only be used for entry at its gym",
"これは単一店舗の定期券です。対象の店舗でのみ入場に使用できます"
],
[
"此為現金折抵資格（非到課補課），請洽櫃檯處理折抵",
"This is a cash-offset entitlement (not a class makeup). Please see the front desk to apply the offset.",
"これは現金充当の資格です（授業の振替ではありません）。充当の手続きはフロントにご相談ください。"
],
[
"此班別目前未開放",
"This class is not open right now",
"このクラスは現在受付していません"
],
[
"此申請已處理",
"This request has already been handled",
"この申請はすでに処理済みです"
],
[
"此申請已處理過",
"This request has already been handled",
"この申請はすでに処理済みです"
],
[
"此票券不屬於你",
"This ticket does not belong to you",
"このチケットはあなたのものではありません"
],
[
"此票券已指派",
"This ticket has already been assigned",
"このチケットはすでに割り当て済みです"
],
[
"此租借已完成付款",
"This rental has already been paid",
"このレンタルはお支払い済みです"
],
[
"此移轉已處理",
"This transfer has already been handled",
"この譲渡はすでに処理済みです"
],
[
"此移轉已逾期並回沖",
"This transfer expired and was reversed",
"この譲渡は期限切れとなり、元に戻されました"
],
[
"此紅利無法移轉",
"This bonus cannot be transferred",
"このボーナスは譲渡できません"
],
[
"此組別已滿（含候補），無法報名",
"This division is full (including waitlist); registration is not possible",
"この部門は満員（キャンセル待ち含む）のため、申し込めません"
],
[
"此補租請求已處理過",
"This add-on rental request has already been handled",
"この追加レンタルの依頼はすでに処理済みです"
],
[
"此補租請求已逾期，請會員重新產生",
"This add-on rental request has expired. Please generate a new one.",
"この追加レンタルの依頼は期限切れです。もう一度作成してください。"
],
[
"此補課報名狀態無法取消",
"This makeup registration cannot be cancelled in its current status",
"この振替の申し込みは現在の状態ではキャンセルできません"
],
[
"此試上名額已因逾期未繳費釋出，請會員重新報名",
"This trial spot was released because payment was overdue. Please register again.",
"支払い期限を過ぎたため、この体験参加の枠は解放されました。もう一度お申し込みください。"
],
[
"此課程 {0} {1} 已有另一個場次，請調整日期或時間。",
"This course already has another session at {0} {1}. Please change the date or time.",
"このコースには{0} {1}にすでに別の回があります。日付または時間を変更してください。"
],
[
"此課程 {0} {1} 已有場次（可能重複建立）。如確要同時段第二場，請先調整時間或取消既有場次。",
"This course already has a session at {0} {1} (it may have been created twice). If you really need a second session in the same slot, please change the time or cancel the existing session first.",
"このコースには{0} {1}にすでに回があります（重複作成の可能性があります）。同じ時間帯に2回目が必要な場合は、先に時間を変更するか既存の回を取り消してください。"
],
[
"此課程不允許申請暫停",
"This course does not allow pause requests",
"このコースでは一時停止の申請はできません"
],
[
"此課程僅接受現場現金繳納，不接受轉帳",
"This course accepts in-person cash payment only, not bank transfer",
"このコースは店頭での現金払いのみで、銀行振込は受け付けていません"
],
[
"此課程報名已在暫停中",
"This course registration is already paused",
"このコースの申し込みはすでに一時停止中です"
],
[
"此課程已有審核中的申請，請等待審核結果",
"This course already has a request under review. Please wait for the result.",
"このコースにはすでに審査中の申請があります。結果をお待ちください。"
],
[
"此課程已無未來場次",
"This course has no upcoming sessions",
"このコースには今後の回がありません"
],
[
"此課程暫停申請審核中，暫不可申請轉讓",
"A pause request for this course is under review; a transfer cannot be requested for now",
"このコースの一時停止申請が審査中のため、現在は譲渡を申請できません"
],
[
"此課程暫停申請審核中，暫不可請假",
"A pause request for this course is under review; leave cannot be requested for now",
"このコースの一時停止申請が審査中のため、現在は欠席申請できません"
],
[
"此課程未開放試上",
"Trial classes are not open for this course",
"このコースは体験参加を受け付けていません"
],
[
"此課程目前未開放報名",
"This course is not open for registration right now",
"このコースは現在、申し込みを受け付けていません"
],
[
"此課程退費申請審核中，暫不可使用補課資格",
"A refund request for this course is under review; makeup credits cannot be used for now",
"このコースの返金申請が審査中のため、現在は振替資格を使用できません"
],
[
"此課程退費申請審核中，暫不可申請暫停",
"A refund request for this course is under review; a pause cannot be requested for now",
"このコースの返金申請が審査中のため、現在は一時停止を申請できません"
],
[
"此課程退費申請審核中，暫不可申請轉讓",
"A refund request for this course is under review; a transfer cannot be requested for now",
"このコースの返金申請が審査中のため、現在は譲渡を申請できません"
],
[
"此課程退費申請審核中，暫不可請假",
"A refund request for this course is under review; leave cannot be requested for now",
"このコースの返金申請が審査中のため、現在は欠席申請できません"
],
[
"此課程限未滿 18 歲學員報名，請確認報名對象是否正確選擇子女／生日是否填寫正確",
"This course is only for students under 18. Please check that the right child is selected and the birthday is correct.",
"このコースは18歳未満の方のみ申し込めます。お子さまの選択と生年月日が正しいかご確認ください。"
],
[
"此課程限未滿 18 歲學員報名，請確認生日是否填寫正確",
"This course is only for students under 18. Please check that the birthday is correct.",
"このコースは18歳未満の方のみ申し込めます。生年月日が正しいかご確認ください。"
],
[
"此課程限未滿 18 歲學員，轉讓對象不符資格",
"This course is only for students under 18; the transfer recipient is not eligible",
"このコースは18歳未満の方のみ対象のため、譲渡先は対象外です"
],
[
"此賽事不可使用補課券抵費",
"Makeup credits cannot be used for this competition",
"この大会では振替券を使用できません"
],
[
"此賽事尚未完成各身份收費設定，請洽館方",
"This competition's fees for each category have not been set up yet. Please contact the gym.",
"この大会の区分ごとの料金がまだ設定されていません。ジムにお問い合わせください。"
],
[
"此賽事目前未開放報名",
"This competition is not open for registration right now",
"この大会は現在、申し込みを受け付けていません"
],
[
"此路線已下架，無法記錄",
"This route has been taken down and cannot be logged",
"このルートは撤去されているため、記録できません"
],
[
"此連結已失效",
"This link is no longer valid",
"このリンクは無効になりました"
],
[
"此連結已過期",
"This link has expired",
"このリンクは有効期限が切れています"
],
[
"此連結無效",
"This link is invalid",
"このリンクは無効です"
],
[
"此電話號碼已被使用",
"This phone number is already in use",
"この電話番号はすでに使用されています"
],
[
"此電話號碼已被其他會員使用",
"This phone number is already used by another member",
"この電話番号は他の会員がすでに使用しています"
],
[
"此預約已取消或已結束",
"This booking was cancelled or has ended",
"この予約は取り消されたか、すでに終了しています"
],
[
"此預約已完成付款",
"This booking has already been paid",
"この予約はお支払い済みです"
],
[
"此驗證請求已處理過",
"This verification request has already been handled",
"この認証リクエストはすでに処理済みです"
],
[
"此體驗課程類型未開放",
"This experience class type is not open",
"この体験クラスの種類は受付していません"
],
[
"此體驗課程類型未開放（請改由課程試上報名）",
"This experience class type is not open (please register through course trials instead)",
"この体験クラスの種類は受付していません（コースの体験参加からお申し込みください）"
],
[
"此黑卡已停用",
"This black card is disabled",
"このブラックカードは停止されています"
],
[
"此黑卡已綁定會員",
"This black card is already linked to a member",
"このブラックカードはすでに会員に紐づけられています"
],
[
"歸還已確認",
"Return confirmed",
"返却を確認しました"
],
[
"每條路線請填寫岩點顏色",
"Please enter the hold colour for each route",
"各ルートのホールドの色を入力してください"
],
[
"比賽日為 {0}，今日不可報到",
"The competition date is {0}; check-in is not available today",
"大会日は{0}のため、本日はチェックインできません"
],
[
"沒有可用的補課券（需未使用且報名時尚未到期）",
"No makeup credits available (they must be unused and not expired at the time of registration)",
"利用できる振替券がありません（未使用で、申し込み時点で有効期限内である必要があります）"
],
[
"法定代理人簽名儲存失敗，請稍後重新送出",
"Saving the legal guardian's signature failed. Please try submitting again.",
"法定代理人の署名の保存に失敗しました。しばらくしてからもう一度送信してください。"
],
[
"法定代理人簽署完成，報名已生效",
"The legal guardian has signed; your registration is now effective",
"法定代理人が署名しました。申し込みが有効になりました"
],
[
"活動一天前已鎖定，如需異動請洽櫃檯",
"Registration is locked one day before the event. Please contact the front desk for any changes.",
"イベントの1日前に受付が締め切られます。変更はフロントにご相談ください。"
],
[
"無效的器材類型: {0}",
"Invalid equipment type: {0}",
"無効な器材の種類です：{0}"
],
[
"無效的報到 QR",
"Invalid check-in QR code",
"無効なチェックインQRです"
],
[
"無效的租借月數（{0}）",
"Invalid rental months ({0})",
"無効なレンタル月数です（{0}）"
],
[
"無效的簽名連結",
"Invalid signing link",
"無効な署名リンクです"
],
[
"無效的驗證資訊",
"Invalid verification information",
"無効な認証情報です"
],
[
"無效的驗證連結",
"Invalid verification link",
"無効な認証リンクです"
],
[
"無權操作",
"You are not allowed to do this",
"この操作は許可されていません"
],
[
"無權限取消此報名",
"You are not allowed to cancel this registration",
"この申し込みをキャンセルする権限がありません"
],
[
"無權限查看",
"You are not allowed to view this",
"閲覧する権限がありません"
],
[
"無此完攀記錄",
"No such send record found",
"該当する完登記録が見つかりません"
],
[
"無法計算分數",
"The score cannot be calculated",
"スコアを計算できません"
],
[
"申請已拒絕",
"Request rejected",
"申請は却下されました"
],
[
"申請已核准",
"Request approved",
"申請は承認されました"
],
[
"申請已送出，請等待審核",
"Request submitted. Please wait for review.",
"申請を送信しました。審査をお待ちください。"
],
[
"申請已送出，請等待工作人員確認付款",
"Request submitted. Please wait for staff to confirm payment.",
"申請を送信しました。スタッフの入金確認をお待ちください。"
],
[
"申請退費需填寫退款銀行代碼與帳號",
"To request a refund, please enter the refund bank code and account number",
"返金を申請するには、返金先の銀行コードと口座番号の入力が必要です"
],
[
"申請退費需填寫退費銀行代碼與帳號",
"To request a refund, please enter the refund bank code and account number",
"返金を申請するには、返金先の銀行コードと口座番号の入力が必要です"
],
[
"登入已失效，請重新登入",
"Your login is no longer valid. Please log in again.",
"ログインの有効期限が切れました。もう一度ログインしてください。"
],
[
"登入已過期，請重新登入",
"Your login has expired. Please log in again.",
"ログインの有効期限が切れました。もう一度ログインしてください。"
],
[
"登入成功",
"Login successful",
"ログインしました"
],
[
"目前密碼不正確",
"Incorrect current password",
"現在のパスワードが正しくありません"
],
[
"目前沒有尚未上課的堂次可暫停",
"There are no upcoming sessions to pause",
"一時停止できる今後の回がありません"
],
[
"票券不存在（{0}）",
"Ticket does not exist ({0})",
"チケットが存在しません（{0}）"
],
[
"票券已使用或作廢",
"The ticket has been used or voided",
"チケットは使用済み、または無効です"
],
[
"票券移轉成功",
"Ticket transferred",
"チケットを譲渡しました"
],
[
"租借申請已取消{0}",
"Rental request cancelled{0}",
"レンタルの申請を取り消しました{0}"
],
[
"移轉次數必須大於 0",
"The number to transfer must be greater than 0",
"譲渡する回数は1以上である必要があります"
],
[
"移轉次數需至少 1",
"You must transfer at least 1",
"譲渡は最低1回から可能です"
],
[
"移轉申請已送出，等待對方確認",
"Transfer request sent; waiting for the other person to confirm",
"譲渡の申請を送信しました。相手の確認をお待ちください"
],
[
"簽名完成，謝謝您！風險安全聲明書與墜落測驗同意書皆已完成。",
"Signed. Thank you! Both the Liability Waiver and the Fall Test Consent Form are complete.",
"署名が完了しました。ありがとうございます！リスク・安全に関する同意書と墜落テスト同意書の両方が完了しました。"
],
[
"簽名連結已過期（72小時有效）",
"The signing link has expired (valid for 72 hours)",
"署名リンクの有効期限が切れています（72時間有効）"
],
[
"簽署完成，報名已確認",
"Signed; your registration is confirmed",
"署名が完了し、申し込みが確定しました"
],
[
"紅利已使用",
"Bonus already used",
"ボーナスは使用済みです"
],
[
"紅利已移轉（到期日 {0} 不延長）",
"Bonus transferred (the expiry date {0} is not extended)",
"ボーナスを譲渡しました（有効期限{0}は延長されません）"
],
[
"紅利已過期",
"Bonus has expired",
"ボーナスは有効期限が切れています"
],
[
"紅利已過期，無法移轉",
"The bonus has expired and cannot be transferred",
"ボーナスは有効期限が切れているため譲渡できません"
],
[
"組別不正確",
"Invalid division",
"部門が正しくありません"
],
[
"組別已滿（含候補），無法重新報名",
"This division is full (including waitlist); you cannot register again",
"この部門は満員（キャンセル待ち含む）のため、再度申し込めません"
],
[
"繳費日期須為 3 日內",
"The payment date must be within 3 days",
"支払い日は3日以内である必要があります"
],
[
"繳費日期須為報名日起 3 日內",
"The payment date must be within 3 days of registration",
"支払い日は申し込み日から3日以内である必要があります"
],
[
"繳費資訊已更新，請等待館方確認",
"Payment details updated. Please wait for the gym to confirm.",
"お支払い情報を更新しました。ジムの確認をお待ちください。"
],
[
"補課券已核發",
"Makeup credit issued",
"振替券を発行しました"
],
[
"補課只能在同一場館進行",
"Makeups can only be done at the same gym",
"振替は同じジムでのみ行えます"
],
[
"補課只能選擇相同班別、或本班別可補課去的類型的課程",
"Makeups can only be chosen from the same class or from types this class can make up into",
"振替は、同じクラス、またはこのクラスが振替できる種類のコースからのみ選べます"
],
[
"補課報名成功",
"Makeup registered",
"振替の申し込みが完了しました"
],
[
"補課場次不可請假；如無法出席請於上課一天前取消補課",
"Leave cannot be requested for a makeup session; if you cannot attend, please cancel the makeup at least one day before class",
"振替の回では欠席申請できません。出席できない場合は、授業の1日前までに振替をキャンセルしてください"
],
[
"補課資格已使用",
"This makeup credit has already been used",
"この振替資格はすでに使用済みです"
],
[
"補課資格已過期",
"This makeup credit has expired",
"この振替資格は有効期限が切れています"
],
[
"補課／試上場次不可申請暫停；如無法出席請於上課一天前取消補課",
"A pause cannot be requested for a makeup/trial session; if you cannot attend, please cancel at least one day before class",
"振替／体験参加の回では一時停止を申請できません。出席できない場合は、授業の1日前までにキャンセルしてください"
],
[
"補課／試上場次不可申請轉讓",
"A transfer cannot be requested for a makeup/trial session",
"振替／体験参加の回では譲渡を申請できません"
],
[
"補課／試上場次不可申請退費；如無法出席請於上課一天前取消補課",
"A refund cannot be requested for a makeup/trial session; if you cannot attend, please cancel at least one day before class",
"振替／体験参加の回では返金を申請できません。出席できない場合は、授業の1日前までにキャンセルしてください"
],
[
"裝置驗證成功，登入成功",
"Device verified; login successful",
"端末の認証が完了し、ログインしました"
],
[
"要續約的定期票不存在",
"The pass to renew does not exist",
"更新する定期券が存在しません"
],
[
"訪客無法使用補課券，請以會員帳號報名",
"Guests cannot use makeup credits. Please register with a member account.",
"ゲストは振替券を使用できません。会員アカウントでお申し込みください。"
],
[
"註冊成功，請至信箱完成驗證",
"Registered. Please check your inbox to verify your email.",
"登録が完了しました。受信箱でメールアドレスを認証してください。"
],
[
"該堂名額已滿（可能已由候補遞補、他人補課或試上），無法取消請假",
"That session is full (the spot may have been taken by a waitlist promotion, someone else's makeup or trial), so the leave cannot be cancelled",
"その回は満員です（キャンセル待ちの繰り上げ、他の方の振替や体験参加で埋まった可能性があります）。欠席を取り消せません"
],
[
"該堂課已開始或結束，無法取消請假",
"That class has already started or ended, so the leave cannot be cancelled",
"その授業はすでに開始または終了しているため、欠席を取り消せません"
],
[
"課程已取消",
"Course cancelled",
"コースを取り消しました"
],
[
"課程已轉讓予 {0}（過戶 {1} 堂未上場次），轉讓費 NT${2} 請館方現場收取",
"Course transferred to {0} ({1} remaining sessions reassigned); the NT${2} transfer fee will be collected in person by the gym",
"コースを{0}さんに譲渡しました（未受講{1}回分を名義変更）。譲渡手数料 NT${2} はジムが店頭で受け取ります"
],
[
"請上傳證明文件",
"Please upload a supporting document",
"証明書類をアップロードしてください"
],
[
"請上傳證明文件（必填）",
"Please upload a supporting document (required)",
"証明書類をアップロードしてください（必須）"
],
[
"請使用忘記密碼功能設定密碼",
"Please use “Forgot password” to set a password",
"「パスワードを忘れた方」からパスワードを設定してください"
],
[
"請先勾選同意",
"Please tick the agreement first",
"先に同意にチェックしてください"
],
[
"請先完成簽名",
"Please sign first",
"先に署名してください"
],
[
"請先完成風險安全聲明書簽署",
"Please sign the Liability Waiver first",
"先にリスク・安全に関する同意書に署名してください"
],
[
"請先登入",
"Please log in first",
"先にログインしてください"
],
[
"請先簽名",
"Please sign first",
"先に署名してください"
],
[
"請先簽署免責同意書",
"Please sign the liability waiver first",
"先に免責同意書に署名してください"
],
[
"請先簽署墜落測驗同意書",
"Please sign the Fall Test Consent Form first",
"先に墜落テスト同意書に署名してください"
],
[
"請先簽署墜落測驗同意書（體驗課程可未通過墜測入場，但須簽署同意書）",
"Please sign the Fall Test Consent Form first (you can join an experience class without passing the fall test, but the consent form must be signed)",
"先に墜落テスト同意書に署名してください（体験クラスは墜落テスト未合格でも参加できますが、同意書への署名は必要です）"
],
[
"請先記錄完攀才能分享您的完攀影片",
"Please log your send first before sharing your send video",
"完登動画をシェアする前に、先に完登を記録してください"
],
[
"請同意個資使用聲明",
"Please agree to the personal data statement",
"個人情報の取り扱いに同意してください"
],
[
"請填寫 Line ID",
"Please enter your Line ID",
"LINE IDを入力してください"
],
[
"請填寫「{0}」",
"Please enter “{0}”",
"「{0}」を入力してください"
],
[
"請填寫匯款帳號末五碼",
"Please enter the last 5 digits of the transfer account",
"振込口座の下5桁を入力してください"
],
[
"請填寫匯款銀行名稱",
"Please enter the name of the bank you transferred from",
"振込元の銀行名を入力してください"
],
[
"請填寫卡片與對方手機",
"Please enter the card and the other person's phone number",
"カードと相手の電話番号を入力してください"
],
[
"請填寫參加人員資料",
"Please enter the participant details",
"参加者の情報を入力してください"
],
[
"請填寫地址",
"Please enter your address",
"住所を入力してください"
],
[
"請填寫姓名",
"Please enter your name",
"氏名を入力してください"
],
[
"請填寫實際匯款金額",
"Please enter the actual transfer amount",
"実際の振込金額を入力してください"
],
[
"請填寫緊急聯絡人姓名與電話",
"Please enter the emergency contact's name and phone number",
"緊急連絡先の氏名と電話番号を入力してください"
],
[
"請填寫平常練習岩館",
"Please enter your usual climbing gym",
"普段のクライミングジムを入力してください"
],
[
"請填寫手機號碼",
"Please enter your mobile phone number",
"携帯電話番号を入力してください"
],
[
"請填寫有效的 Email",
"Please enter a valid email",
"有効なメールアドレスを入力してください"
],
[
"請填寫生日",
"Please enter your birthday",
"生年月日を入力してください"
],
[
"請填寫票券類型、票券ID和對方手機",
"Please enter the ticket type, ticket ID and the other person's phone number",
"チケットの種類、チケットID、相手の電話番号を入力してください"
],
[
"請填寫繳費日期",
"Please enter the payment date",
"支払い日を入力してください"
],
[
"請填寫聯絡人姓名",
"Please enter the contact name",
"連絡先の氏名を入力してください"
],
[
"請填寫聯絡電話",
"Please enter the contact phone number",
"連絡先の電話番号を入力してください"
],
[
"請填寫身分證字號",
"Please enter your ID number",
"身分証番号を入力してください"
],
[
"請填寫轉帳日期",
"Please enter the transfer date",
"振込日を入力してください"
],
[
"請填寫體驗日期",
"Please enter the experience date",
"体験日を入力してください"
],
[
"請提供法定代理人簽名",
"Please provide the legal guardian's signature",
"法定代理人の署名をご提供ください"
],
[
"請法定代理人簽名",
"The legal guardian must sign",
"法定代理人の署名が必要です"
],
[
"請輸入完整手機號碼，或對方的完整姓名／暱稱（至少 2 個字）",
"Please enter the full phone number, or the other person's full name/nickname (at least 2 characters)",
"電話番号を最後まで入力するか、相手の氏名／ニックネームを完全に入力してください（2文字以上）"
],
[
"請輸入有效的 Instagram 連結（instagram.com）",
"Please enter a valid Instagram link (instagram.com)",
"有効なInstagramのリンク（instagram.com）を入力してください"
],
[
"請輸入電話、姓名或暱稱",
"Please enter a phone number, name or nickname",
"電話番号、氏名、またはニックネームを入力してください"
],
[
"請選擇事由",
"Please select a reason",
"事由を選択してください"
],
[
"請選擇付款方式",
"Please select a payment method",
"お支払い方法を選択してください"
],
[
"請選擇借出日期",
"Please select a pickup date",
"貸出日を選択してください"
],
[
"請選擇卡片句子",
"Please choose a card message",
"カードのメッセージを選択してください"
],
[
"請選擇取貨館別",
"Please select a pickup gym",
"受け取り店舗を選択してください"
],
[
"請選擇圖片",
"Please select an image",
"画像を選択してください"
],
[
"請選擇場館",
"Please select a gym",
"ジムを選択してください"
],
[
"請選擇性別",
"Please select your gender",
"性別を選択してください"
],
[
"請選擇收件人",
"Please select a recipient",
"宛先を選択してください"
],
[
"請選擇新場次",
"Please select a new session",
"新しい回を選択してください"
],
[
"請選擇有效的租借月數",
"Please select a valid rental period in months",
"有効なレンタル月数を選択してください"
],
[
"請選擇檔案",
"Please select a file",
"ファイルを選択してください"
],
[
"請選擇歸還日期",
"Please select a return date",
"返却日を選択してください"
],
[
"請選擇每週抱石頻率",
"Please select how often you boulder each week",
"週あたりのボルダリング頻度を選択してください"
],
[
"請選擇目前抱石最高級數",
"Please select the highest bouldering grade you currently climb",
"現在登れるボルダリングの最高グレードを選択してください"
],
[
"請選擇租借項目",
"Please select the rental items",
"レンタルする項目を選択してください"
],
[
"請選擇符合的事由",
"Please select a matching reason",
"該当する事由を選択してください"
],
[
"請選擇至少一項加入原因",
"Please select at least one reason for joining",
"参加の理由を1つ以上選択してください"
],
[
"請選擇要使用的優惠折扣券",
"Please select the discount card to use",
"使用する割引券を選択してください"
],
[
"請選擇貼紙",
"Please choose a sticker",
"ステッカーを選択してください"
],
[
"請選擇轉讓對象",
"Please select a recipient to transfer to",
"譲渡先を選択してください"
],
[
"請選擇體驗日期",
"Please select an experience date",
"体験日を選択してください"
],
[
"請閱讀並同意注意事項",
"Please read and agree to the notes",
"注意事項をお読みの上、同意してください"
],
[
"證明文件合計請小於 5MB",
"Supporting documents must total less than 5MB",
"証明書類は合計5MB未満にしてください"
],
[
"證明文件最多 {0} 份",
"Up to {0} supporting documents",
"証明書類は最大{0}件までです"
],
[
"證明文件格式僅限圖片（JPG／PNG／WebP）或 PDF",
"Supporting documents must be images (JPG/PNG/WebP) or PDF",
"証明書類は画像（JPG／PNG／WebP）またはPDFのみです"
],
[
"路線不存在",
"Route not found",
"ルートが見つかりません"
],
[
"輸入太長",
"Input is too long",
"入力が長すぎます"
],
[
"退款金額無效",
"Invalid refund amount",
"返金額が無効です"
],
[
"這張補課券剛剛已被使用，請重新選擇",
"This makeup credit was just used. Please choose again.",
"この振替券はたった今使用されました。もう一度選択してください。"
],
[
"這是暫停回課排定的堂數，如需調整請洽櫃檯",
"These sessions are scheduled for your paused-course return; please contact the front desk to make changes",
"これは一時停止からの復帰として組まれた回です。変更はフロントにご相談ください"
],
[
"連結已過期，請聯絡館方重新發送",
"The link has expired. Please contact the gym to have it sent again.",
"リンクの有効期限が切れています。ジムに再送をご依頼ください。"
],
[
"連結已過期，請重新申請",
"The link has expired. Please request it again.",
"リンクの有効期限が切れています。もう一度申請してください。"
],
[
"連結無效或已過期",
"The link is invalid or has expired",
"リンクが無効、または有効期限が切れています"
],
[
"連結無效，請重新申請密碼重設",
"The link is invalid. Please request a password reset again.",
"リンクが無効です。パスワードの再設定をもう一度申請してください。"
],
[
"運動按摩費用請於按摩當天直接交給按摩師，不需轉帳或繳費給櫃檯",
"Please pay the massage fee directly to the therapist on the day; no bank transfer or payment to the front desk is needed",
"マッサージの料金は当日、施術者に直接お支払いください。銀行振込やフロントでのお支払いは不要です"
],
[
"金額不正確",
"Incorrect amount",
"金額が正しくありません"
],
[
"錯誤次數過多，請 {0} 分鐘後再試",
"Too many wrong attempts. Please try again in {0} minutes.",
"誤りが多すぎます。{0}分後にもう一度お試しください。"
],
[
"限會員本人操作",
"Only the member can do this",
"会員ご本人のみ操作できます"
],
[
"隊伍介紹已儲存",
"Team introduction saved",
"チーム紹介を保存しました"
],
[
"電話請輸入至少 7 碼",
"Please enter at least 7 digits for the phone number",
"電話番号は7桁以上で入力してください"
],
[
"需於上課一天前取消補課",
"Makeups must be cancelled at least one day before class",
"振替は授業の1日前までにキャンセルする必要があります"
],
[
"需於上課前 {0} 小時提出請假",
"Leave must be requested at least {0} hours before class",
"欠席は授業の{0}時間前までに申請する必要があります"
],
[
"需於入場當日才能記錄完攀（請先於該館完成入場）",
"You can only log a send on the day you entered (please enter that gym first)",
"完登の記録は入場した当日のみ可能です（先にそのジムに入場してください）"
],
[
"預約已送出！請於 3 日內完成匯款，我們確認後會與您聯繫。",
"Booking submitted! Please complete the transfer within 3 days; we will contact you after confirming.",
"予約を送信しました！3日以内にお振り込みください。確認後、ご連絡いたします。"
],
[
"預約已送出，請於3日內完成匯款",
"Booking submitted. Please complete the transfer within 3 days.",
"予約を送信しました。3日以内にお振り込みください。"
],
[
"館方回覆後才能再次提問",
"You can ask again after the gym replies",
"ジムからの返信後に、もう一度質問できます"
],
[
"館方已確認收款，如需修改請洽櫃檯",
"The gym has confirmed your payment. Please contact the front desk to make changes.",
"ジムが入金を確認済みです。変更はフロントにご相談ください。"
],
[
"驗證信已重新寄出，請至信箱點擊連結完成驗證",
"The verification email has been resent. Please click the link in your inbox to verify.",
"認証メールを再送しました。受信箱のリンクをクリックして認証してください。"
],
[
"驗證碼已過期，請重新登入取得新驗證碼",
"The verification code has expired. Please log in again to get a new one.",
"認証コードの有効期限が切れています。もう一度ログインして新しいコードを取得してください。"
],
[
"驗證碼錯誤",
"Incorrect verification code",
"認証コードが正しくありません"
],
[
"驗證碼錯誤次數過多，請重新登入取得新驗證碼",
"Too many wrong verification codes. Please log in again to get a new one.",
"認証コードの誤りが多すぎます。もう一度ログインして新しいコードを取得してください。"
],
[
"驗證請求不存在",
"Verification request not found",
"認証リクエストが見つかりません"
],
[
"驗證連結已過期，請重新申請",
"The verification link has expired. Please request it again.",
"認証リンクの有効期限が切れています。もう一度申請してください。"
],
[
"黑卡已過期",
"This black card has expired",
"このブラックカードは有効期限が切れています"
],
[
"黑卡次數已用完",
"This black card has no uses left",
"このブラックカードは使用回数が残っていません"
],
[
"黑卡無效或已無剩餘次數",
"The black card is invalid or has no uses left",
"ブラックカードが無効、または残り回数がありません"
],
[
"黑卡綁定成功",
"Black card linked",
"ブラックカードを紐づけました"
]
];

const STATIC = new Map();
const DYNAMIC = [];
for (const [zh, en, ja] of DATA) {
  if (/\{\d+\}/.test(zh)) {
    const esc = zh.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    // {n} → 非貪婪擷取；先處理 {} 以外的跳脫，再把 \{n\}（已被上面保留為字面 { }）換成擷取群組
    const src = esc.replace(/\{(\d+)\}/g, '(.+?)');
    DYNAMIC.push([new RegExp('^' + src + '$', 's'), en, ja]);
  } else {
    STATIC.set(zh, [en, ja]);
  }
}

// 參數本身若是館別名稱，也一併翻成對應語言（例如「此 QR 為「新竹館」入場碼」）
const PARAM_I18N = {
  en: { '新竹館': 'Hsinchu', '士林館': 'Shilin', '全館': 'All gyms' },
  ja: { '新竹館': '新竹店', '士林館': '士林店', '全館': '全店舗' },
};

export function translateApiMessage(msg, lang) {
  if (typeof msg !== 'string' || !msg || (lang !== 'en' && lang !== 'ja')) return msg;
  const idx = lang === 'en' ? 0 : 1;
  const hit = STATIC.get(msg);
  if (hit) return hit[idx];
  for (const [re, en, ja] of DYNAMIC) {
    const m = msg.match(re);
    if (!m) continue;
    const tpl = lang === 'en' ? en : ja;
    return tpl.replace(/\{(\d+)\}/g, (_, n) => {
      const v = m[Number(n) + 1];
      return v == null ? '' : (PARAM_I18N[lang][v] || v);
    });
  }
  return msg;
}

// 就地替換回應物件上的 message（成功與錯誤回應共用）
export function translateResponseData(data, lang) {
  if (data && typeof data === 'object' && typeof data.message === 'string') data.message = translateApiMessage(data.message, lang);
  return data;
}
