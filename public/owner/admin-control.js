(function setupAdminControlTower() {
  const $ = (selector) => document.querySelector(selector);
  const money = (value) => `${Number(value || 0).toLocaleString()}원`;
  const dateInput = (offsetDays = 0) => { const date=new Date(Date.now()+offsetDays*86400000); date.setMinutes(date.getMinutes()-date.getTimezoneOffset()); return date.toISOString().slice(0,16); };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let mounted = false;
  let adminMembers = [];
  let adminEvents = [];
  let adminCards = [];
  let adminPopups = [];
  let adminCommunity = [];
  let adminRecreation = [];
  let recreationSubmissions = [];
  const recreationExtensions = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/gif":"gif", "video/mp4":"mp4", "video/webm":"webm" };

  function client() { return window.motfSupabase; }
  function requireAdmin() { if (window.motfCurrentProfile?.role !== "admin") throw new Error("운영자 권한이 필요합니다."); }
  async function confirmWrite(query) {
    const { data, error } = await query.select("id").single();
    if (error) throw error;
    if (!data?.id) throw new Error("저장된 항목을 확인하지 못했습니다.");
    return data.id;
  }
  function panelShell(id, title, text, inner) { return `<section id="panel-${id}" class="panel admin-control-panel"><div class="view-title"><div><h1>${title}</h1><p>${text}</p></div></div>${inner}</section>`; }

  async function uploadMedia(file, folder) {
    if (!file) return null;
    const nameExtension = String(file.name || "file").split(".").pop().toLowerCase();
    const mime = file.type || (folder === "recreation" && /^(jpe?g|jfif)$/.test(nameExtension) ? "image/jpeg" : "");
    const extension = (folder === "recreation" && recreationExtensions[mime]) || nameExtension;
    const path = `${folder}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${extension}`;
    const { error } = await client().storage.from("content-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: mime || undefined,
    });
    if (error) throw error;
    return client().storage.from("content-media").getPublicUrl(path).data.publicUrl;
  }

  async function uploadMediaList(fileList, folder) {
    return Promise.all(Array.from(fileList || []).map((file) => uploadMedia(file, folder)));
  }

  function guide(title, body) {
    return `<aside class="admin-guide"><strong>${title}</strong><p>${body}</p></aside>`;
  }

  window.motfMountAdminControlTower = function mount() {
    if (window.motfCurrentProfile?.role !== "admin") return;
    const anchor=$("#motfLaunchAdminMenuAnchor");
    if(anchor) anchor.outerHTML=`
      <li><button class="menu-item" id="m-btn-commerce" onclick="motfOpenAdminControl('master-commerce')"><i data-lucide="badge-percent"></i> 포인트·쿠폰·수수료</button></li>
      <li><button class="menu-item" id="m-btn-discovery" onclick="motfOpenAdminControl('master-discovery')"><i data-lucide="list-ordered"></i> 숙소 노출 관리</button></li>
      <li><button class="menu-item" id="m-btn-launch-content" onclick="motfOpenAdminControl('master-launch-content')"><i data-lucide="megaphone"></i> 이벤트·배너·콘텐츠</button></li>`;
    if (!mounted || !$("#panel-master-commerce")) {
      const content=$(".content-area");
      content.insertAdjacentHTML("beforeend", panelShell("master-commerce","포인트·쿠폰·수수료","할인 재원과 정산 기준을 한곳에서 관리합니다.",commerceHtml()));
      content.insertAdjacentHTML("beforeend", panelShell("master-discovery","숙소 노출 관리","검색 결과와 홈 추천 영역의 노출 기준을 관리합니다.",`${guide("노출 순서와 랜덤 가중치", "노출 순서는 숫자가 작을수록 먼저 보입니다. 랜덤 가중치는 같은 순서 안에서 섞일 때의 등장 확률이며 0이면 랜덤 추천에서 제외됩니다. 추천 체크는 홈의 주요 숙소 후보에 포함시키는 설정입니다.")}<div class="admin-list-toolbar"><input id="adminDiscoverySearch" type="search" placeholder="숙소·마트 이름 검색"></div><div id="adminDiscoveryList" class="admin-control-list"></div>`));
      content.insertAdjacentHTML("beforeend", panelShell("master-launch-content","이벤트·배너·콘텐츠","사용자 화면에 공개되는 운영 콘텐츠를 등록한 뒤 언제든 수정할 수 있습니다.",contentHtmlV2()));
      bindFormsV2();
      mounted = true;
    }
    window.lucide?.createIcons();
  };

  window.motfOpenAdminControl = async function open(panelId) {
    requireAdmin();
    document.querySelectorAll(".panel").forEach((panel) => panel.classList.remove("active"));
    document.querySelectorAll(".menu-item").forEach((button) => button.classList.remove("active"));
    $(`#panel-${panelId}`)?.classList.add("active");
    $(`#m-btn-${panelId.replace("master-","")}`)?.classList.add("active");
    if(panelId==="master-commerce") await loadCommerce();
    if(panelId==="master-discovery") await loadDiscoveryV2();
    if(panelId==="master-launch-content") await loadContentV2();
  };

  function commerceHtml(){ return `<div class="admin-control-grid">
    <form id="adminCommissionForm" class="admin-control-card"><h2>베타 기본 수수료</h2>${guide("정산 기준", "숙소와 마트의 기본 중개 수수료율입니다. 업장별 예외는 숙소 노출 관리에서 따로 설정하며, 포인트·쿠폰 할인액은 모티프 부담으로 기록되고 파트너 정산 원금은 할인 전 상품가를 기준으로 계산합니다.")}<label>숙소 수수료율 (%)<input name="stayRate" type="number" min="0" max="100" step="0.1" value="3.5"></label><label>마트 수수료율 (%)<input name="marketRate" type="number" min="0" max="100" step="0.1" value="3.5"></label><button class="primary-btn" type="submit">기본 수수료 저장</button></form>
    <form id="adminPointForm" class="admin-control-card"><h2>회원 포인트 조정</h2>${guide("포인트 사용법", "회원 검색 후 지급은 양수, 회수는 음수로 입력합니다. 모든 변경은 사유와 함께 원장에 남고 이용자는 마이페이지에서 확인합니다.")}<label>회원 검색<input id="adminPointMemberSearch" type="search" placeholder="이름·이메일·전화번호"></label><label>회원<select name="userId" required></select></label><label>증감 포인트<input name="amount" type="number" required placeholder="예: 10000 또는 -5000"></label><label>사유<input name="reason" required maxlength="120"></label><button class="primary-btn" type="submit">포인트 반영</button></form>
    <form id="adminCouponForm" class="admin-control-card admin-control-card-wide"><h2>할인코드 만들기</h2>${guide("쿠폰 적용 순서", "결제 전 사용자가 적용 버튼을 누르면 유효기간·최소 주문액·사용 횟수를 즉시 검증합니다. 정률 할인은 최대 할인액을 함께 두는 것이 안전합니다.")}<div class="admin-form-grid"><label>코드<input name="code" required maxlength="30"></label><label>이름<input name="name" required maxlength="80"></label><label>할인 방식<select name="discountType"><option value="percent">할인율</option><option value="fixed">정액</option></select></label><label>할인값<input name="discountValue" type="number" min="1" required></label><label>최대 할인액<input name="maximumDiscount" type="number" min="0"></label><label>최소 주문액<input name="minimumAmount" type="number" min="0" value="0"></label><label>전체 사용 한도<input name="totalUsageLimit" type="number" min="1" placeholder="미입력 시 무제한"></label><label>1인 사용 한도<input name="perUserLimit" type="number" min="1" value="1"></label><label>적용 대상<select name="appliesTo"><option value="all">전체</option><option value="stay">숙소</option><option value="market">마트</option></select></label><label>시작<input name="startsAt" type="datetime-local" required value="${dateInput()}"></label><label>종료<input name="endsAt" type="datetime-local" required value="${dateInput(30)}"></label></div><button class="primary-btn" type="submit">할인코드 발급</button></form>
    <form id="adminCampaignForm" class="admin-control-card admin-control-card-wide"><h2>포인트 적립 캠페인</h2>${guide("자동 적립", "활성 기간 안에 완료된 거래에 적립률을 적용합니다. 건당 최대 포인트를 비워두면 상한이 없습니다.")}<div class="admin-form-grid"><label>캠페인명<input name="name" required></label><label>대상<select name="kind"><option value="all">전체</option><option value="stay">숙소</option><option value="market">마트</option></select></label><label>적립률 (%)<input name="rate" type="number" min="0" max="100" step="0.1" value="1"></label><label>건당 최대 포인트<input name="maxPoints" type="number" min="0"></label><label>시작<input name="startsAt" type="datetime-local" required value="${dateInput()}"></label><label>종료<input name="endsAt" type="datetime-local" required value="${dateInput(90)}"></label></div><button class="primary-btn" type="submit">캠페인 시작</button></form></div><div class="admin-control-split"><section><h2>할인코드 목록</h2><div id="adminCouponList" class="admin-control-list"></div></section><section><h2>포인트 캠페인</h2><div id="adminCampaignList" class="admin-control-list"></div></section></div>`; }

  function contentHtml(){ return `<form id="adminSocialForm" class="admin-control-card admin-social-form"><h2>공식 채널</h2><div class="admin-form-grid"><label class="admin-field-wide">Instagram 주소<input name="instagramUrl" type="url" placeholder="https://www.instagram.com/..."></label></div><button class="secondary-btn" type="submit">채널 저장</button></form><div class="admin-content-tabs"><button class="active" data-admin-content-tab="events">MOriginal</button><button data-admin-content-tab="cards">카드뉴스</button><button data-admin-content-tab="popups">팝업</button><button data-admin-content-tab="community">커뮤니티</button><button data-admin-content-tab="recreation">레크레이션</button></div>
    <section data-admin-content-pane="events">${guide("신청 버튼은 자동으로 바뀝니다", "신청 시작 전에는 ‘곧 신청’, 신청 기간에는 구글폼으로 바로 이동하는 ‘신청 중’ 버튼, 마감 시각 이후나 정원 도달 시에는 ‘마감’, 행사 종료 후에는 ‘종료’로 표시됩니다. 화면이 열려 있어도 시작 시각에 맞춰 자동 갱신됩니다.")}<form id="adminEventForm" class="admin-control-card"><h2>MOriginal 등록</h2><div class="admin-form-grid"><label>제목<input name="title" required></label><label>짧은 소개<input name="shortDescription" required></label><label>포스터 파일<input name="posterFile" type="file" accept="image/*" required></label><label>추가 사진<input name="galleryFiles" type="file" accept="image/*" multiple></label><label>장소명<input name="venueName"></label><label>행사 시작<input name="startsAt" type="datetime-local" required></label><label>행사 종료<input name="endsAt" type="datetime-local" required></label><label>신청 시작<input name="opensAt" type="datetime-local" required></label><label>신청 마감<input name="closesAt" type="datetime-local" required></label><label>1인 가격<input name="price" type="number" min="0" required></label><label>정원<input name="capacity" type="number" min="1" required></label><label>구글폼 URL<input name="formUrl" type="url" placeholder="https://forms.gle/..."></label><label>홍보 영상 URL<input name="promoVideoUrl" type="url" placeholder="https://youtu.be/..."></label><label>상태<select name="status"><option value="scheduled">일정에 따라 자동</option><option value="draft">임시저장</option><option value="closed">수동 마감</option><option value="completed">진행 종료</option></select></label><label class="admin-field-wide">상세 소개<textarea name="description" rows="5"></textarea></label><label class="admin-field-wide">하이라이트 (줄바꿈 구분)<textarea name="highlights" rows="3"></textarea></label></div><button class="primary-btn" type="submit">MOriginal 저장</button></form><div id="adminEventList" class="admin-control-list"></div></section>
    <section data-admin-content-pane="cards" hidden><form id="adminCardForm" class="admin-control-card"><h2>홈 카드뉴스 등록</h2><div class="admin-form-grid"><label>제목<input name="title" required></label><label>설명<input name="subtitle"></label><label>이미지 파일<input name="imageFile" type="file" accept="image/*" required></label><label>연결 URL<input name="linkUrl" type="url"></label><label>노출 위치<select name="placement"><option value="card_news">카드뉴스</option><option value="promotion">프로모션</option><option value="hero">첫 화면</option></select></label><label>순서<input name="sortOrder" type="number" value="100"></label></div><button class="primary-btn" type="submit">카드 등록</button></form><div id="adminCardList" class="admin-control-list"></div></section>
    <section data-admin-content-pane="popups" hidden><form id="adminPopupForm" class="admin-control-card"><h2>팝업 등록</h2><div class="admin-form-grid"><label>제목<input name="title" required></label><label>이미지 파일<input name="imageFile" type="file" accept="image/*"></label><label>연결 URL<input name="linkUrl" type="url"></label><label>시작<input name="startsAt" type="datetime-local" required value="${dateInput()}"></label><label>종료<input name="endsAt" type="datetime-local" required value="${dateInput(7)}"></label><label>닫기 유지 일수<input name="dismissDays" type="number" min="0" value="1"></label><label class="admin-field-wide">내용<textarea name="body" rows="3"></textarea></label></div><button class="primary-btn" type="submit">팝업 등록</button></form><div id="adminPopupList" class="admin-control-list"></div></section>
    <section data-admin-content-pane="community" hidden><form id="adminCommunityForm" class="admin-control-card"><h2>운영팀 커뮤니티 게시글</h2><div class="admin-form-grid"><label>게시판<select name="board"><option value="market-share">나눔장터</option><option value="match">대결신청</option><option value="field-info">현장정보</option></select></label><label>제목<input name="title" required maxlength="100"></label><label class="admin-field-wide">내용<textarea name="body" rows="6" required></textarea></label><label class="admin-field-wide">사진·영상 첨부<input name="mediaFiles" type="file" accept="image/*,video/*" multiple></label></div><button class="primary-btn" type="submit">운영팀 글 게시</button></form><div id="adminCommunityList" class="admin-control-list"></div></section>
    <section data-admin-content-pane="recreation" hidden>${guide("레크레이션 목록 관리", "이용자 추천은 검토 후 아래 양식으로 정식 등록합니다. 공개/비공개, 수정, 삭제가 가능하며 사진과 예시 영상도 파일로 첨부할 수 있습니다.")}<form id="adminRecreationForm" class="admin-control-card"><input name="activityId" type="hidden"><h2>레크레이션 등록·수정</h2><div class="admin-form-grid"><label>이름<input name="title" required></label><label>진행 유형<select name="playType"><option value="icebreak">아이스브레이킹</option><option value="team">팀전</option><option value="solo">개인전</option></select></label><label>최소 인원<input name="peopleMin" type="number" min="1"></label><label>최대 인원<input name="peopleMax" type="number" min="1"></label><label>소요 시간(분)<input name="duration" type="number" min="1"></label><label>공간<select name="spaces" multiple size="2"><option value="indoor">실내</option><option value="outdoor">야외</option></select></label><label class="admin-field-wide">한 줄 소개<input name="summary" required></label><label class="admin-field-wide">준비물 (쉼표 구분)<input name="materials"></label><label class="admin-field-wide">진행 방법<textarea name="instructions" rows="4"></textarea></label><label class="admin-field-wide">대본 예시<textarea name="scriptExample" rows="4"></textarea></label><label class="admin-field-wide">사진·영상<input name="mediaFiles" type="file" accept="image/*,video/*" multiple></label><label>노출 순서<input name="sortOrder" type="number" value="100"></label><label class="admin-inline-check"><input name="isActive" type="checkbox" checked>즉시 공개</label></div><div class="motf-admin-action-group"><button class="primary-btn" type="submit">저장</button><button class="secondary-btn" type="button" id="adminRecreationReset">새로 작성</button></div></form><div id="adminRecreationList" class="admin-control-list"></div></section>`; }

  function contentHtmlV2() {
    const actions = `<div class="motf-admin-action-group"><button class="secondary-btn" type="button" data-admin-content-preview>미리보기</button><button class="primary-btn" type="submit">저장</button><button class="secondary-btn" type="button" data-v2-reset>새로 작성</button></div>`;
    return `<form id="adminSocialFormV2" class="admin-control-card admin-social-form"><h2>공식 채널</h2><div class="admin-form-grid"><label class="admin-field-wide">Instagram 주소<input name="instagramUrl" type="url" placeholder="https://www.instagram.com/..."></label></div><button class="secondary-btn" type="submit">채널 저장</button></form>
      <div class="admin-content-tabs"><button class="active" data-admin-content-tab="events">MOriginal</button><button data-admin-content-tab="banners">메인 배너</button><button data-admin-content-tab="cards">카드뉴스</button><button data-admin-content-tab="popups">팝업</button><button data-admin-content-tab="community">커뮤니티</button><button data-admin-content-tab="recreation">레크레이션</button></div>
      ${window.motfAdminBanners.html()}
      ${window.motfAdminCommunityRecords.html()}
      <section data-admin-content-pane="events"><form id="adminEventFormV2" class="admin-control-card"><input name="recordId" type="hidden"><h2>MOriginal 등록·수정</h2><div class="admin-form-grid"><label>제목<input name="title" required></label><label>짧은 소개<input name="shortDescription" required></label><label>포스터 파일<input name="posterFile" type="file" accept="image/*"></label><label>추가 사진<input name="galleryFiles" type="file" accept="image/*" multiple></label><label>장소명<input name="venueName"></label><label>행사 시작<input name="startsAt" type="datetime-local" required></label><label>행사 종료<input name="endsAt" type="datetime-local" required></label><label>신청 시작<input name="opensAt" type="datetime-local" required></label><label>신청 마감<input name="closesAt" type="datetime-local" required></label><label>1인 가격<input name="price" type="number" min="0" required></label><label>정원<input name="capacity" type="number" min="1" required></label><label>구글폼 URL<input name="formUrl" type="url"></label><label>홍보 영상 URL<input name="promoVideoUrl" type="url"></label><label>상태<select name="status"><option value="scheduled">일정에 따라 자동</option><option value="draft">임시저장</option><option value="closed">수동 마감</option><option value="completed">진행 종료</option></select></label><label class="admin-field-wide">상세 소개<textarea name="description" rows="5"></textarea></label><label class="admin-field-wide">하이라이트 (줄바꿈 구분)<textarea name="highlights" rows="3"></textarea></label></div>${actions}</form><div id="adminEventListV2" class="admin-control-list"></div></section>
      <section data-admin-content-pane="cards" hidden><form id="adminCardFormV2" class="admin-control-card"><input name="recordId" type="hidden"><h2>카드뉴스·프로모션 등록·수정</h2><div class="admin-form-grid"><label>제목<input name="title" required></label><label>설명<input name="subtitle"></label><label>이미지 파일<input name="imageFile" type="file" accept="image/*"></label><label>연결 URL<input name="linkUrl" type="url"></label><label>콘텐츠 유형<select name="placement"><option value="card_news">카드뉴스</option><option value="promotion">프로모션</option><option value="hero">moTF PICK</option></select></label><label>moTF PICK 위치<select name="homeSlot"><option value="">미사용</option><option value="1">1 · 큰 카드</option><option value="2">2 · 오른쪽 위</option><option value="3">3 · 오른쪽 아래</option></select></label><label>목록 순서<input name="sortOrder" type="number" min="0" max="99" value="3"></label></div>${actions}</form><div id="adminCardListV2" class="admin-control-list"></div></section>
      <section data-admin-content-pane="popups" hidden><form id="adminPopupFormV2" class="admin-control-card"><input name="recordId" type="hidden"><h2>팝업 등록·수정</h2><div class="admin-form-grid"><label>제목<input name="title" required></label><label>이미지 파일<input name="imageFile" type="file" accept="image/*"></label><label>연결 URL<input name="linkUrl" type="url"></label><label>버튼 문구<input name="linkLabel" maxlength="40" placeholder="자세히 보기"></label><label>팝업 위치<select name="position"><option value="center">화면 중앙</option><option value="top">화면 상단</option><option value="bottom-right">오른쪽 아래</option></select></label><label>디자인<select name="presentation"><option value="classic">기본</option><option value="image">이미지 전체 보기</option><option value="notice">텍스트 공지</option></select></label><label>시작<input name="startsAt" type="datetime-local" required value="${dateInput()}"></label><label>종료<input name="endsAt" type="datetime-local" required value="${dateInput(7)}"></label><label>닫기 유지 일수<input name="dismissDays" type="number" min="0" max="365" value="1"></label><label class="admin-field-wide">내용<textarea name="body" rows="3"></textarea></label></div>${actions}</form><div id="adminPopupListV2" class="admin-control-list"></div></section>
      <section data-admin-content-pane="community" hidden><form id="adminCommunityFormV2" class="admin-control-card"><input name="recordId" type="hidden"><h2>운영팀 게시글 등록·수정</h2><div class="admin-form-grid"><label>게시판<select name="board"><option value="market-share">나눔장터</option><option value="match">대결신청</option><option value="field-info">현장정보</option></select></label><label>제목<input name="title" required maxlength="100"></label><label class="admin-field-wide">내용<textarea name="body" rows="6" required></textarea></label><label class="admin-field-wide">사진·영상 첨부<input name="mediaFiles" type="file" accept="image/*,video/*" multiple></label></div>${actions}</form><div id="adminCommunityListV2" class="admin-control-list"></div><div id="adminCommunityDetailV2" class="admin-community-detail"></div></section>
      <section data-admin-content-pane="recreation" hidden><section class="admin-control-card"><h2>이용자 추천 접수함</h2><div id="adminRecreationInbox"></div></section><form id="adminRecreationFormV2" class="admin-control-card"><input name="recordId" type="hidden"><input name="sourceSubmissionId" type="hidden"><p id="adminSubmissionContext" hidden></p><h2>레크레이션 등록·수정</h2><div class="admin-form-grid"><label>이름<input name="title" required></label><label>진행 유형<select name="playType"><option value="icebreak">아이스브레이킹</option><option value="team">팀전</option><option value="solo">개인전</option></select></label><label>최소 인원<input name="peopleMin" type="number" min="1"></label><label>최대 인원<input name="peopleMax" type="number" min="1"></label><label>소요 시간(분)<input name="duration" type="number" min="1"></label><label>공간<select name="spaces" multiple size="2"><option value="indoor">실내</option><option value="outdoor">야외</option></select></label><label class="admin-field-wide">한 줄 소개<input name="summary" required></label><label class="admin-field-wide">준비물 (쉼표 구분)<input name="materials"></label><label class="admin-field-wide">진행 방법<textarea name="instructions" rows="4"></textarea></label><label class="admin-field-wide">진행 대본<textarea name="scriptExample" rows="4"></textarea></label><label>예시 영상 URL<input name="exampleVideoUrl" type="url" placeholder="https://youtu.be/..."></label><label>대본 파일<input name="scriptFile" type="file" accept=".txt,.pdf,.doc,.docx,application/pdf"></label><label>대표 사진<input name="coverFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif,.jfif"></label><div id="adminRecreationCover" class="admin-field-wide admin-saved-recreation-media" hidden></div><label class="admin-field-wide">예시 문제<textarea name="exampleQuestions" maxlength="8000" rows="5"></textarea></label><label>예시 문제 사진<input name="exampleFiles" type="file" accept="image/jpeg,image/png,image/webp,image/gif,.jfif" multiple></label><div id="adminRecreationExamples" class="admin-field-wide admin-saved-recreation-media" hidden></div><label class="admin-field-wide">사진·영상 추가<input name="mediaFiles" type="file" accept="image/jpeg,image/png,image/webp,image/gif,.jfif,video/mp4,video/webm" multiple></label><div class="admin-field-wide admin-saved-recreation-media" id="adminSavedRecreationMedia" hidden></div><label>노출 순서<input name="sortOrder" type="number" value="100"></label><label class="admin-inline-check"><input name="isActive" type="checkbox" checked>즉시 공개</label></div>${actions}</form><div id="adminRecreationListV2" class="admin-control-list"></div></section>`;
  }

  function toLocalDateTime(value) {
    if (!value) return "";
    const date = new Date(value);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  }

  function resetV2Form(form) {
    form?.reset();
    if (form?.recordId) form.recordId.value = "";
    if (form?.sourceSubmissionId) {
      form.sourceSubmissionId.value = "";
      $("#adminSubmissionContext").hidden = true;
      setRecreationAttachments();
    }
    if (form?.sortOrder) form.sortOrder.value = form.id.includes("Card") ? 3 : 100;
    if (form?.isActive) form.isActive.checked = true;
  }

  function bindFormsV2() {
    window.motfAdminProductReviews?.bind();
    window.motfAdminBanners.bind({ upload:uploadMedia, reload:loadContentV2 });
    window.motfAdminCommunityRecords.bind();
    $("#adminSocialFormV2")?.addEventListener("submit", saveSocialV2);
    $("#adminEventFormV2")?.addEventListener("submit", saveEventV2);
    $("#adminCardFormV2")?.addEventListener("submit", saveCardV2);
    $("#adminPopupFormV2")?.addEventListener("submit", savePopupV2);
    $("#adminCommunityFormV2")?.addEventListener("submit", saveCommunityV2);
    const recreationForm = $("#adminRecreationFormV2");
    if (recreationForm) setRecreationAttachments();
    recreationForm?.addEventListener("submit", saveRecreationV2);
    recreationForm?.addEventListener("change", changeRecreationAttachments);
    recreationForm?.addEventListener("click", toggleRecreationAttachment);
    $("#adminDiscoverySearch")?.addEventListener("input", () => { if (window.innerWidth < 1024) loadDiscoveryV2(); });
    document.addEventListener("click", handleAdminV2Click);
  }

  async function handleAdminV2Click(event) {
    const tab = event.target.closest("[data-admin-content-tab]");
    if (tab && tab.closest("#panel-master-launch-content")) {
      document.querySelectorAll("[data-admin-content-tab]").forEach((item) => item.classList.toggle("active", item === tab));
      document.querySelectorAll("[data-admin-content-pane]").forEach((item) => { item.hidden = item.dataset.adminContentPane !== tab.dataset.adminContentTab; });
      return;
    }
    const reset = event.target.closest("[data-v2-reset]");
    if (reset) return resetV2Form(reset.closest("form"));
    const fromSubmission = event.target.closest("[data-edit-recreation-submission]");
    if (fromSubmission) return editSubmission(fromSubmission.dataset.editRecreationSubmission);
    const preview = event.target.closest("[data-admin-content-preview]");
    if (preview) return showDraftPreview(preview.closest("form"));
    const edit = event.target.closest("[data-v2-edit]");
    if (edit) return editContentV2(edit.dataset.v2Edit, edit.dataset.id);
    const detail = event.target.closest("[data-community-detail]");
    if (detail) return loadCommunityDetailV2(detail.dataset.communityDetail);
    const commentDelete = event.target.closest("[data-comment-delete]");
    if (commentDelete && confirm("이 댓글만 삭제하시겠습니까?")) {
      const { error } = await client().from("community_comments").delete().eq("id", commentDelete.dataset.commentDelete);
      if (error) return alert(error.message);
      return loadCommunityDetailV2(commentDelete.dataset.postId);
    }
    const update = event.target.closest("[data-v2-update]");
    if (update) {
      const [table, id, field, value] = update.dataset.v2Update.split(":");
      const parsed = value === "true" ? true : value === "false" ? false : value;
      try { requireAdmin(); await confirmWrite(client().from(table).update({ [field]: parsed }).eq("id", id)); await loadContentV2(); }
      catch (error) { alert(error.message); }
      return;
    }
    const remove = event.target.closest("[data-v2-delete]");
    if (remove && confirm("이 항목을 삭제하시겠습니까?")) {
      const [table, id] = remove.dataset.v2Delete.split(":");
      try { requireAdmin(); await confirmWrite(client().from(table).delete().eq("id", id)); await loadContentV2(); }
      catch (error) { alert(error.message); }
    }
  }

  function discoverySelect(value, attr, id, labels) {
    const current = Math.max(0, Math.min(3, Number(value) || 0));
    return `<select ${attr}="${id}">${labels.map((label, index) => `<option value="${index}" ${current === index ? "selected" : ""}>${index} · ${label}</option>`).join("")}</select>`;
  }

  async function loadDiscoveryV2() {
    const { data, error } = await client().from("businesses").select("id,business_name,business_type,approval_status,is_featured,display_order,discovery_weight,commission_rate_override").order("display_order");
    const el = $("#adminDiscoveryList");
    if (error) return el.textContent = error.message;
    const query = $("#adminDiscoverySearch")?.value.trim().toLowerCase() || "";
    const rows = (data || []).filter((item) => String(item.business_name || "").toLowerCase().includes(query));
    el.innerHTML = rows.length ? `<div class="admin-discovery-toolbar">
      <label class="admin-inline-check"><input type="checkbox" id="adminDiscoverySelectAll"> 전체 선택</label>
      <label>선택 순서<select id="adminDiscoveryBulkOrder"><option value="">유지</option>${[0,1,2,3].map((value) => `<option value="${value}">${value}</option>`).join("")}</select></label>
      <label>선택 가중치<select id="adminDiscoveryBulkWeight"><option value="">유지</option>${[0,1,2,3].map((value) => `<option value="${value}">${value}</option>`).join("")}</select></label>
      <label>홈 추천<select id="adminDiscoveryBulkFeatured"><option value="">유지</option><option value="true">추천</option><option value="false">해제</option></select></label>
      <button class="secondary-btn" type="button" id="adminDiscoveryApplyBulk">선택 항목 적용</button>
      <button class="primary-btn" type="button" id="adminDiscoverySaveAll">전체 저장</button>
    </div>${rows.map((item) => `<article class="admin-control-row" data-discovery-row="${item.id}"><label class="admin-discovery-selector" title="선택"><input type="checkbox" data-discovery-select="${item.id}"></label><div><strong>${escapeHtml(item.business_name)}</strong><span>${item.business_type === "stay" ? "숙소" : "마트"} · ${escapeHtml(item.approval_status)}</span></div><label>노출 순서${discoverySelect(item.display_order, "data-business-order", item.id, ["가장 먼저", "앞쪽", "보통", "뒤쪽"])}</label><label>랜덤 가중치${discoverySelect(item.discovery_weight, "data-business-weight", item.id, ["랜덤 제외", "보통", "자주", "우선"])}</label><label>개별 수수료(%)<input type="number" step="0.1" value="${item.commission_rate_override == null ? "" : Number(item.commission_rate_override) * 100}" data-business-rate="${item.id}"></label><label class="admin-inline-check"><input type="checkbox" ${item.is_featured ? "checked" : ""} data-business-featured="${item.id}">홈 추천</label><button class="secondary-btn" type="button" data-save-discovery="${item.id}">저장</button></article>`).join("")}` : '<div class="admin-control-empty">검색 결과가 없습니다.</div>';
    el.querySelectorAll("[data-save-discovery]").forEach((button) => button.addEventListener("click", () => saveDiscoveryV2(button.dataset.saveDiscovery)));
    $("#adminDiscoverySelectAll")?.addEventListener("change", (event) => el.querySelectorAll("[data-discovery-select]").forEach((input) => { input.checked = event.target.checked; }));
    $("#adminDiscoveryApplyBulk")?.addEventListener("click", () => {
      const ids = [...el.querySelectorAll("[data-discovery-select]:checked")].map((input) => input.dataset.discoverySelect);
      if (!ids.length) return alert("먼저 변경할 업장을 선택해주세요.");
      const order = $("#adminDiscoveryBulkOrder").value;
      const weight = $("#adminDiscoveryBulkWeight").value;
      const featured = $("#adminDiscoveryBulkFeatured").value;
      ids.forEach((id) => {
        if (order !== "") $(`[data-business-order="${id}"]`).value = order;
        if (weight !== "") $(`[data-business-weight="${id}"]`).value = weight;
        if (featured !== "") $(`[data-business-featured="${id}"]`).checked = featured === "true";
      });
    });
    $("#adminDiscoverySaveAll")?.addEventListener("click", () => saveDiscoveryRows(rows.map((item) => item.id), true));
  }

  async function saveDiscoveryRows(ids, reload = false) {
    const button = $("#adminDiscoverySaveAll");
    if (button) { button.disabled = true; button.textContent = "저장 중..."; }
    const results = await Promise.all(ids.map((id) => {
      const order = Number($(`[data-business-order="${id}"]`).value);
      const weight = Number($(`[data-business-weight="${id}"]`).value);
      const rateValue = $(`[data-business-rate="${id}"]`).value;
      return client().rpc("admin_update_business_commerce", { target_business_id:id, commission_rate:rateValue === "" ? null : Number(rateValue) / 100, featured:$(`[data-business-featured="${id}"]`).checked, target_display_order:order, target_discovery_weight:weight });
    }));
    const failed = results.filter((result) => result.error);
    if (failed.length) { if (button) button.disabled = false; return alert(`${failed.length}개 항목을 저장하지 못했습니다.\n${failed[0].error.message}`); }
    if (reload) await loadDiscoveryV2();
    alert(`${ids.length}개 업장의 노출 설정을 저장했습니다.`);
  }

  async function saveDiscoveryV2(id) {
    await saveDiscoveryRows([id], true);
  }

  function contentRow(item, label, table, actions, kind = "") {
    return `<article class="admin-control-row admin-content-row ${kind}"><div><strong>${escapeHtml(label)}</strong><span>${escapeHtml(item.id)}</span></div><div class="motf-admin-action-group">${actions}<button class="motf-reject-action-btn" type="button" data-v2-delete="${table}:${item.id}">삭제</button></div></article>`;
  }

  async function loadContentV2() {
    window.motfAdminProductReviews?.load();
    window.motfAdminCommunityRecords.load();
    const [events, cards, popups, recreation, community, social, submissions] = await Promise.all([
      client().from("platform_events").select("*").order("created_at", { ascending:false }),
      client().from("homepage_cards").select("*").order("sort_order"),
      client().from("popup_banners").select("*").order("created_at", { ascending:false }),
      client().from("recreation_activities").select("*").order("sort_order"),
      client().from("community_posts").select("*").is("deleted_at", null).neq("board_key", "together").order("created_at", { ascending:false }).limit(100),
      client().from("platform_settings").select("setting_value").eq("setting_key", "social").maybeSingle(),
      client().from("recreation_submissions").select("*").eq("review_status", "pending").order("created_at", { ascending:false }).limit(100),
    ]);
    [events, cards, popups, recreation, community].forEach((result) => { if (result.error) console.warn(result.error); });
    adminEvents = events.data || []; adminCards = cards.data || []; adminPopups = popups.data || []; adminRecreation = recreation.data || []; adminCommunity = community.data || [];
    recreationSubmissions = submissions.data || [];
    const inbox = $("#adminRecreationInbox");
    inbox.innerHTML = recreationSubmissions.map(submissionRow).join("") || '<p>접수된 추천이 없습니다.</p>';
    listReadError(inbox, submissions);
    window.motfAdminBanners.apply(adminCards, adminEvents);
    $("#adminSocialFormV2").instagramUrl.value = social.data?.setting_value?.instagram_url || "";
    $("#adminEventListV2").innerHTML = adminEvents.map((item) => contentRow(item, `${item.title} · ${eventStatusLabel(item)} · ${new Date(item.starts_at).toLocaleString()}`, "platform_events", `<button class="secondary-btn" data-v2-edit="event" data-id="${item.id}">수정</button><button class="secondary-btn" data-v2-update="platform_events:${item.id}:status:${item.status === "closed" ? "scheduled" : "closed"}">${item.status === "closed" ? "자동화 재개" : "신청 마감"}</button>`)).join("") || '<div class="admin-control-empty">등록된 항목이 없습니다.</div>';
    $("#adminCardListV2").innerHTML = adminCards.map((item) => contentRow(item, `${item.title} · ${item.placement === "promotion" ? "프로모션" : item.placement === "hero" ? `moTF PICK ${item.home_slot || "미지정"}` : "카드뉴스"} · ${item.is_active ? "노출" : "숨김"}`, "homepage_cards", `<button class="secondary-btn" data-v2-edit="card" data-id="${item.id}">수정</button><button class="secondary-btn" data-v2-update="homepage_cards:${item.id}:is_active:${!item.is_active}">${item.is_active ? "숨기기" : "노출"}</button>`, `content-kind-${item.placement}`)).join("") || '<div class="admin-control-empty">등록된 항목이 없습니다.</div>';
    $("#adminPopupListV2").innerHTML = adminPopups.map((item) => contentRow(item, `${item.title} · ${new Date(item.ends_at).toLocaleString()}까지`, "popup_banners", `<button class="secondary-btn" data-v2-edit="popup" data-id="${item.id}">수정</button><button class="secondary-btn" data-v2-update="popup_banners:${item.id}:is_active:${!item.is_active}">${item.is_active ? "중지" : "노출"}</button>`)).join("") || '<div class="admin-control-empty">등록된 항목이 없습니다.</div>';
    $("#adminCommunityListV2").innerHTML = adminCommunity.map((item) => contentRow(item, `${item.title} · ${item.author_name} · ${item.is_hidden ? "숨김" : "공개"}`, "community_posts", `<button class="secondary-btn" data-community-detail="${item.id}">본문·댓글</button><button class="secondary-btn" data-v2-edit="community" data-id="${item.id}">수정</button><button class="secondary-btn" data-v2-update="community_posts:${item.id}:is_hidden:${!item.is_hidden}">${item.is_hidden ? "공개" : "숨기기"}</button>`)).join("") || '<div class="admin-control-empty">등록된 항목이 없습니다.</div>';
    $("#adminRecreationListV2").innerHTML = adminRecreation.map((item) => contentRow(item, `${item.title} · ${playTypeLabel(item.play_type)} · ${item.is_active ? "공개" : "비공개"} · 첨부 ${recreationMediaUrls(item.media_urls).length}개`, "recreation_activities", `<button class="secondary-btn" data-v2-edit="recreation" data-id="${item.id}">수정</button><button class="secondary-btn" data-v2-update="recreation_activities:${item.id}:is_active:${!item.is_active}">${item.is_active ? "비공개" : "공개"}</button>`)).join("") || '<div class="admin-control-empty">등록된 항목이 없습니다.</div>';
    listReadError($("#adminEventListV2"), events);
    listReadError($("#adminCardListV2"), cards);
    listReadError($("#adminHomeBannerList"), cards);
    listReadError($("#adminPopupListV2"), popups);
    listReadError($("#adminCommunityListV2"), community);
    listReadError($("#adminRecreationListV2"), recreation);
  }

  function listReadError(element, result) {
    if (!element || !result.error) return;
    element.textContent = `목록을 불러오지 못했습니다. ${result.error.message}`;
  }
  function safeMedia(value) {
    try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) ? url.href : ""; }
    catch { return ""; }
  }
  function recreationMediaUrls(value) {
    return [...new Set((Array.isArray(value) ? value : []).map(safeMedia).filter(Boolean))];
  }
  function isRecreationImage(url) {
    return /\.(png|jpe?g|jfif|webp|gif)$/i.test(new URL(url).pathname);
  }
  const recreationSections = [
    ["coverFile", "#adminRecreationCover", "대표 사진"],
    ["exampleFiles", "#adminRecreationExamples", "예시 사진"],
    ["mediaFiles", "#adminSavedRecreationMedia", "일반 첨부"],
  ];
  let recreationAttachments;
  const recreationObjectUrls = new Map();
  const isRecreationImageFile = file => file.type.startsWith("image/") && Boolean(recreationExtensions[file.type])
    || (!file.type && /\.(jpe?g|jfif)$/i.test(file.name));

  function setRecreationAttachments(item = {}) {
    const draft = (urls) => ({saved:recreationMediaUrls(urls), removed:new Set(), pending:[]});
    recreationAttachments = {
      coverFile:draft([item.cover_image_url]), exampleFiles:draft(item.example_image_urls), mediaFiles:draft(item.media_urls),
    };
    renderRecreationAttachments();
  }

  function recreationFiles() {
    const kept = name => recreationAttachments[name].saved.filter((_, index) => !recreationAttachments[name].removed.has(index));
    return {
      coverFile:recreationAttachments.coverFile.pending[0], cover:kept("coverFile")[0],
      exampleFiles:[...recreationAttachments.exampleFiles.pending], examples:kept("exampleFiles"),
      mediaFiles:[...recreationAttachments.mediaFiles.pending], media:kept("mediaFiles"),
    };
  }

  function renderRecreationAttachments() {
    const currentFiles = new Set(recreationSections.flatMap(([name]) => recreationAttachments[name].pending));
    for (const [file, url] of recreationObjectUrls) {
      if (!currentFiles.has(file)) { URL.revokeObjectURL(url); recreationObjectUrls.delete(file); }
    }
    for (const [name, selector, title] of recreationSections) {
      const gallery = $(selector), { saved, removed, pending } = recreationAttachments[name];
      if (!gallery) continue;
      gallery.hidden = !saved.length && !pending.length;
      gallery.innerHTML = gallery.hidden ? "" : `<strong>${title}</strong><ul>
        ${saved.map((url, index) => {
          const isRemoved = removed.has(index);
          const label = `${title} ${index + 1}`;
          const action = isRemoved ? "되돌리기" : "제거";
          return `<li class="${isRemoved ? "admin-media-removed" : ""}">
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${isRecreationImage(url) ? `<img src="${escapeHtml(url)}" alt="" loading="lazy">` : ""}<span>${label}</span></a>
            ${isRemoved ? "<small>제거 예정</small>" : ""}
            <button class="secondary-btn" type="button" data-recreation-attachment="${name}" data-saved-index="${index}" aria-label="${label} ${action}">${action}</button>
          </li>`;
        }).join("")}
        ${pending.map((file, index) => {
          if (isRecreationImageFile(file) && !recreationObjectUrls.has(file)) recreationObjectUrls.set(file, URL.createObjectURL(file));
          const url = recreationObjectUrls.get(file);
          const label = escapeHtml(file.name);
          return `<li>${url ? `<img src="${escapeHtml(url)}" alt="" loading="lazy">` : ""}<span>${label}</span><small>저장 전</small>
            <button class="secondary-btn" type="button" data-recreation-attachment="${name}" data-pending-index="${index}" aria-label="${label} 선택 취소">선택 취소</button></li>`;
        }).join("")}</ul>`;
    }
  }

  function changeRecreationAttachments(event) {
    const input = event.target;
    if (input.type !== "file" || !recreationSections.some(([name]) => name === input.name) || !input.files.length) return;
    if (!recreationAttachments) setRecreationAttachments();
    const files = Array.from(input.files);
    input.value = "";
    if (event.currentTarget.querySelector('button[type="submit"]').disabled) return;
    const draft = recreationAttachments[input.name];
    draft.pending = input.multiple ? [...draft.pending, ...files] : files;
    renderRecreationAttachments();
  }

  function toggleRecreationAttachment(event) {
    const button = event.target.closest("[data-recreation-attachment]");
    if (!button || event.currentTarget.querySelector('button[type="submit"]').disabled) return;
    const name = button.dataset.recreationAttachment;
    const draft = recreationAttachments[name];
    if (button.hasAttribute("data-saved-index")) {
      const index = Number(button.dataset.savedIndex);
      if (!draft.removed.delete(index)) draft.removed.add(index);
      renderRecreationAttachments();
      event.currentTarget.querySelector(`[data-recreation-attachment="${name}"][data-saved-index="${index}"]`)?.focus({preventScroll:true});
    } else {
      draft.pending.splice(Number(button.dataset.pendingIndex), 1);
      renderRecreationAttachments();
      event.currentTarget.elements[name].focus({preventScroll:true});
    }
  }
  function submissionRow(item) {
    const draft = adminRecreation.some(row => row.source_submission_id === item.id);
    const files = (item.media_urls || []).map(safeMedia).filter(Boolean);
    const spaces = (item.spaces || []).map(value => value === "outdoor" ? "야외" : "실내").join(" · ");
    return `<details class="admin-recreation-submission"><summary>${escapeHtml(item.title)} · ${new Date(item.created_at).toLocaleDateString("ko-KR")}${draft ? " · 작성 중" : ""}</summary><small>${escapeHtml([item.people_label, spaces].filter(Boolean).join(" · "))}</small><p class="admin-community-body">${escapeHtml(item.instructions || "")}</p>${files.map((url, i) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">첨부 ${i+1}</a>`).join(" ")} <button type="button" class="secondary-btn" data-edit-recreation-submission="${escapeHtml(item.id)}">${draft ? "작성 이어가기" : "검토 후 작성"}</button></details>`;
  }
  function editSubmission(id) {
    const item = recreationSubmissions.find(row => row.id === id);
    if (!item) return;
    const draft = adminRecreation.find(row => row.source_submission_id === id);
    if (draft) return editContentV2("recreation", draft.id);
    const form = $("#adminRecreationFormV2");
    resetV2Form(form);
    const fields = form.elements;
    fields.sourceSubmissionId.value = id;
    fields.title.value = item.title;
    fields.instructions.value = item.instructions || "";
    fields.summary.value = item.instructions?.trim().split(/\n/)[0].slice(0,140) || item.title;
    fields.playType.value = item.play_type || "team";
    const counts = (item.people_label || "").match(/\d+/g)?.map(Number) || [];
    if (counts.length === 1 && counts[0] > 0) fields.peopleMax.value = counts[0];
    if (counts.length === 2 && counts[0] > 0 && counts[1] >= counts[0]) {
      fields.peopleMin.value = counts[0]; fields.peopleMax.value = counts[1];
    }
    Array.from(fields.spaces.options).forEach(option => { option.selected = (item.spaces || []).includes(option.value); });
    $("#adminSubmissionContext").textContent = `이용자 추천 원본: ${item.title} ${item.people_label || ""}`.trim();
    $("#adminSubmissionContext").hidden = false;
    setRecreationAttachments({media_urls:item.media_urls});
    form.scrollIntoView({ behavior:"smooth", block:"start" });
  }

  function editContentV2(kind, id, scroll = true) {
    const configs = { event:[adminEvents, "#adminEventFormV2"], card:[adminCards, "#adminCardFormV2"], popup:[adminPopups, "#adminPopupFormV2"], community:[adminCommunity, "#adminCommunityFormV2"], recreation:[adminRecreation, "#adminRecreationFormV2"] };
    const [items, selector] = configs[kind] || [];
    const item = items?.find((row) => row.id === id);
    const form = $(selector);
    if (!item || !form) return;
    resetV2Form(form);
    form.elements.recordId.value = item.id;
    if (kind === "event") {
      form.elements.title.value=item.title||""; form.shortDescription.value=item.short_description||""; form.venueName.value=item.venue_name||"";
      form.startsAt.value=toLocalDateTime(item.starts_at); form.endsAt.value=toLocalDateTime(item.ends_at); form.opensAt.value=toLocalDateTime(item.application_opens_at); form.closesAt.value=toLocalDateTime(item.application_closes_at);
      form.price.value=item.price_per_person||0; form.capacity.value=item.capacity||1; form.formUrl.value=item.google_form_url||""; form.promoVideoUrl.value=item.promo_video_url||""; form.status.value=item.status||"scheduled"; form.description.value=item.description||""; form.highlights.value=(item.highlights||[]).join("\n");
    }
    if (kind === "card") {
      form.elements.title.value=item.title||""; form.subtitle.value=item.subtitle||""; form.linkUrl.value=item.link_url||""; form.placement.value=item.placement||"card_news"; form.homeSlot.value=item.home_slot||""; form.sortOrder.value=item.sort_order??3;
    }
    if (kind === "popup") {
      form.elements.title.value=item.title||""; form.linkUrl.value=item.link_url||""; form.startsAt.value=toLocalDateTime(item.starts_at); form.endsAt.value=toLocalDateTime(item.ends_at); form.dismissDays.value=item.dismiss_days??1; form.body.value=item.body||"";
      form.position.value=item.display_position||"center"; form.presentation.value=item.display_style||"classic"; form.linkLabel.value=item.link_label||"";
    }
    if (kind === "community") {
      form.board.value=item.board_key||"field-info"; form.elements.title.value=item.title||""; form.body.value=item.body||"";
    }
    if (kind === "recreation") {
      setRecreationAttachments(item);
      form.elements.exampleQuestions.value = item.example_questions || "";
      form.elements.sourceSubmissionId.value = item.source_submission_id || "";
      if (item.source_submission_id) {
        $("#adminSubmissionContext").textContent = "이용자 추천에서 작성한 레크레이션";
        $("#adminSubmissionContext").hidden = false;
      }
      form.elements.title.value=item.title||""; form.summary.value=item.summary||""; form.peopleMin.value=item.people_min||""; form.peopleMax.value=item.people_max||""; form.playType.value=item.play_type||"team"; form.duration.value=item.duration_minutes||""; form.materials.value=(item.materials||[]).join(", "); form.instructions.value=item.instructions||""; form.scriptExample.value=item.script_example||""; form.exampleVideoUrl.value=item.example_video_url||""; form.sortOrder.value=item.sort_order??100; form.isActive.checked=Boolean(item.is_active);
      Array.from(form.spaces.options).forEach((option)=>{ option.selected=(item.spaces||[]).includes(option.value); });
    }
    if (scroll) form.scrollIntoView({ behavior:"smooth", block:"start" });
  }

  function showDraftPreview(form) {
    const types = {
      adminEventFormV2:["event",adminEvents,"MOriginal"], adminCardFormV2:["card",adminCards,"카드뉴스"],
      adminPopupFormV2:["popup",adminPopups,"팝업"], adminCommunityFormV2:["community",adminCommunity,"커뮤니티"],
      adminRecreationFormV2:["recreation",adminRecreation,"레크레이션"],
    };
    const type = types[form?.id];
    if (!type) return;
    const [kind, items, label] = type, f = form.elements;
    const value = name => f.namedItem(name)?.value || "";
    const item = items.find(row => row.id === value("recordId"));
    const attachments = kind === "recreation" ? recreationFiles() : null;
    const savedRecreationImage = attachments?.cover || attachments?.media.find(isRecreationImage);
    window.motfPreviewAdminContent(kind, {
      title:value("title"), label:f.namedItem("board")?.selectedOptions?.[0]?.textContent || label,
      image:attachments ? savedRecreationImage : item?.image_url || item?.poster_url || recreationMediaUrls(item?.media_urls).find(isRecreationImage),
      imageFile:attachments ? attachments.coverFile || (savedRecreationImage ? undefined : attachments.mediaFiles.find(isRecreationImageFile))
        : f.namedItem("imageFile")?.files[0] || f.namedItem("posterFile")?.files[0] || Array.from(f.namedItem("mediaFiles")?.files || []).find(isRecreationImageFile),
      exampleQuestions:kind === "recreation" ? value("exampleQuestions") : "",
      exampleImages:attachments?.examples || [],
      exampleFiles:attachments?.exampleFiles || [],
      summary:value("summary") || value("shortDescription") || value("subtitle"),
      body:value("body") || value("instructions") || value("description"),
      script:value("scriptExample"), materials:value("materials"),
      meta:[value("peopleMin") && `최소 ${value("peopleMin")}명`, value("peopleMax") && `최대 ${value("peopleMax")}명`,
        value("duration") && `${value("duration")}분`, playTypeLabel(value("playType")),
        ...Array.from(f.namedItem("spaces")?.selectedOptions || []).map(option => option.textContent)].filter(Boolean),
      position:value("position"), style:value("presentation"), days:Number(value("dismissDays")),
      button:value("linkUrl") ? value("linkLabel") || "자세히 보기" : "",
    });
  }

  async function loadCommunityDetailV2(postId) {
    const post = adminCommunity.find((item) => item.id === postId);
    const { data, error } = await client().from("community_comments").select("id,post_id,user_id,parent_comment_id,body,created_at").eq("post_id", postId).order("created_at");
    const box = $("#adminCommunityDetailV2");
    if (error) return box.textContent = error.message;
    box.innerHTML = `<article><h3>${escapeHtml(post?.title || "게시글 상세")}</h3><p class="admin-community-body">${escapeHtml(post?.body || "")}</p><strong>댓글 ${(data || []).length}개</strong><div class="admin-comment-list">${(data || []).map((comment) => `<div><span>${new Date(comment.created_at).toLocaleString()}${comment.parent_comment_id ? " · 답글" : ""}</span><p>${escapeHtml(comment.body)}</p><button class="motf-reject-action-btn" type="button" data-comment-delete="${comment.id}" data-post-id="${postId}">이 댓글 삭제</button></div>`).join("") || "댓글이 없습니다."}</div></article>`;
    box.scrollIntoView({ behavior:"smooth", block:"nearest" });
  }

  async function saveSocialV2(event) { event.preventDefault(); const url=event.target.instagramUrl.value.trim(); const {error}=await client().from("platform_settings").upsert({setting_key:"social",setting_value:{instagram_url:url},description:"공식 소셜 채널",is_public:true,updated_by:window.motfCurrentProfile.id}); alert(error?error.message:"공식 채널을 저장했습니다."); }

  async function saveEventV2(event) { event.preventDefault(); const f=event.target; await withSubmitting(f, async()=>{ const current=adminEvents.find((x)=>x.id===f.recordId.value); const uploaded=await uploadMedia(f.posterFile.files[0],"events"); const gallery=[...(current?.gallery_urls||[]),...await uploadMediaList(f.galleryFiles.files,"events")]; const payload={slug:current?.slug||`${Date.now()}-${f.elements.title.value.trim().replace(/\s+/g,"-").slice(0,24)}`,title:f.elements.title.value.trim(),short_description:f.shortDescription.value.trim(),description:f.description.value.trim()||null,poster_url:uploaded||current?.poster_url,gallery_urls:gallery,venue_name:f.venueName.value.trim()||null,starts_at:new Date(f.startsAt.value).toISOString(),ends_at:new Date(f.endsAt.value).toISOString(),application_opens_at:new Date(f.opensAt.value).toISOString(),application_closes_at:new Date(f.closesAt.value).toISOString(),price_per_person:Number(f.price.value),capacity:Number(f.capacity.value),google_form_url:f.formUrl.value.trim()||null,promo_video_url:f.promoVideoUrl.value.trim()||null,status:f.status.value,highlights:f.highlights.value.split("\n").map(x=>x.trim()).filter(Boolean),created_by:current?.created_by||window.motfCurrentProfile.id}; if(!payload.poster_url) throw new Error("포스터 파일을 선택해주세요."); const query=current?client().from("platform_events").update(payload).eq("id",current.id):client().from("platform_events").insert(payload); await confirmWrite(query);resetV2Form(f);await loadContentV2(); }); }
  async function saveCardV2(event) { event.preventDefault(); const f=event.target; await withSubmitting(f, async()=>{ const current=adminCards.find((x)=>x.id===f.recordId.value); const uploaded=await uploadMedia(f.imageFile.files[0],"homepage-cards"); const payload={title:f.elements.title.value.trim(),subtitle:f.subtitle.value.trim()||null,image_url:uploaded||current?.image_url,link_url:f.linkUrl.value.trim()||null,placement:f.placement.value,home_slot:f.placement.value==="hero"&&f.homeSlot.value?Number(f.homeSlot.value):null,sort_order:Number(f.sortOrder.value)||0,created_by:current?.created_by||window.motfCurrentProfile.id}; if(!payload.image_url)throw new Error("이미지 파일을 선택해주세요."); if(payload.home_slot){await client().from("homepage_cards").update({home_slot:null}).eq("home_slot",payload.home_slot).neq("id",current?.id||"00000000-0000-0000-0000-000000000000");} const query=current?client().from("homepage_cards").update(payload).eq("id",current.id):client().from("homepage_cards").insert(payload);await confirmWrite(query);resetV2Form(f);await loadContentV2(); }); }
  async function savePopupV2(event) { event.preventDefault(); const f=event.target; await withSubmitting(f, async()=>{ const current=adminPopups.find((x)=>x.id===f.recordId.value); const uploaded=await uploadMedia(f.imageFile.files[0],"popups"); const starts=new Date(f.startsAt.value),ends=new Date(f.endsAt.value);if(ends<=starts)throw new Error("종료 시각은 시작 시각보다 뒤여야 합니다."); const payload={display_position:f.position.value,display_style:f.presentation.value,link_label:f.linkLabel.value.trim()||null,title:f.elements.title.value.trim(),body:f.body.value.trim()||null,image_url:uploaded||current?.image_url||null,link_url:f.linkUrl.value.trim()||null,starts_at:new Date(f.startsAt.value).toISOString(),ends_at:new Date(f.endsAt.value).toISOString(),dismiss_days:Number(f.dismissDays.value),created_by:current?.created_by||window.motfCurrentProfile.id};const query=current?client().from("popup_banners").update(payload).eq("id",current.id):client().from("popup_banners").insert(payload);await confirmWrite(query);resetV2Form(f);await loadContentV2(); }); }
  async function saveCommunityV2(event) {
    event.preventDefault();
    const form = event.currentTarget, f = form.elements;
    await withSubmitting(form, async () => {
      requireAdmin();
      const current = adminCommunity.find(x => x.id === f.recordId.value);
      const title = f.title.value.trim(), body = f.body.value.trim();
      if (!title || !body) throw new Error("제목과 내용을 입력해주세요.");
      const media = [...(current?.media_urls || []), ...await uploadMediaList(f.mediaFiles.files, "community")];
      const table = client().from("community_posts");
      const fields = { board_key:f.board.value, title, body, media_urls:media };
      await confirmWrite(current ? table.update(fields).eq("id", current.id) :
        table.insert({ ...fields, author_id:window.motfCurrentProfile.id, author_name:"운영팀", is_hidden:false }));
      resetV2Form(form);
      await loadContentV2();
      alert(current?.is_hidden ? "숨김 상태로 수정했습니다." : "커뮤니티에 공개했습니다.");
    });
  }
  async function saveRecreationV2(event) {
    event.preventDefault();
    const form = event.currentTarget, f = form.elements;
    await withSubmitting(form, async () => {
      requireAdmin();
      const current = adminRecreation.find(x => x.id === f.recordId.value);
      const submission = recreationSubmissions.find(x => x.id === f.sourceSubmissionId.value);
      const title = f.title.value.trim(), summary = f.summary.value.trim();
      const min = Number(f.peopleMin.value) || null, max = Number(f.peopleMax.value) || null;
      if (!title || !summary) throw new Error("이름과 한 줄 소개를 입력해주세요.");
      if (min && max && min > max) throw new Error("최대 인원은 최소 인원 이상이어야 합니다.");
      const { coverFile, cover, exampleFiles, examples:keptExamples, mediaFiles, media:previousMedia } = recreationFiles();
      const imageFiles = [...(coverFile ? [coverFile] : []), ...exampleFiles];
      if (imageFiles.some(file => !isRecreationImageFile(file))) {
        throw new Error("대표·예시 사진은 JPG, PNG, WebP 또는 GIF 파일을 선택해주세요.");
      }
      if (imageFiles.some(file => !file.size || file.size > 20 * 1024 * 1024)) throw new Error("사진은 파일당 최대 20MB까지 첨부할 수 있습니다.");
      if (keptExamples.length + exampleFiles.length > 10) throw new Error("예시 문제 사진은 최대 10장까지 등록할 수 있습니다.");
      const [uploaded, coverUpload, exampleUploads] = await Promise.all([
        uploadMediaList(mediaFiles, "recreation"), uploadMedia(coverFile, "recreation"), uploadMediaList(exampleFiles, "recreation"),
      ]);
      if ([...uploaded, ...(coverFile ? [coverUpload] : []), ...exampleUploads].some(url => !safeMedia(url))) throw new Error("업로드된 첨부 주소를 확인하지 못했습니다.");
      const media = recreationMediaUrls([...previousMedia, ...uploaded]);
      const scriptFile = await uploadMedia(f.scriptFile.files[0], "recreation-scripts");
      const fields = {
        title, summary, people_min:min, people_max:max, spaces:Array.from(f.spaces.selectedOptions).map(x => x.value),
        play_type:f.playType.value, duration_minutes:Number(f.duration.value) || null,
        materials:f.materials.value.split(",").map(x => x.trim()).filter(Boolean),
        instructions:f.instructions.value.trim() || null, script_example:f.scriptExample.value.trim() || null,
        example_video_url:f.exampleVideoUrl.value.trim() || null, script_file_url:scriptFile || current?.script_file_url || null,
        media_urls:media, is_active:f.isActive.checked, sort_order:Number(f.sortOrder.value || 100),
        cover_image_url:safeMedia(coverUpload || cover) || null,
        example_questions:f.exampleQuestions.value.trim() || null,
        example_image_urls:recreationMediaUrls([...keptExamples, ...exampleUploads]),
        source_submission_id:current?.source_submission_id || submission?.id || null,
      };
      const table = client().from("recreation_activities");
      const query = current ? table.update(fields).eq("id", current.id) : table.insert({ ...fields, created_by:window.motfCurrentProfile.id });
      const {data:saved,error} = await query.select("*").single();
      if (error) throw error;
      if (!saved?.id) throw new Error("저장된 레크레이션을 확인하지 못했습니다.");
      adminRecreation = [...adminRecreation.filter(item => item.id !== saved.id), saved];
      f.recordId.value = saved.id;
      const savedMedia = recreationMediaUrls(saved.media_urls);
      const savedExamples = recreationMediaUrls(saved.example_image_urls);
      if (media.length !== savedMedia.length || media.some(url => !savedMedia.includes(url)) ||
        fields.example_image_urls.length !== savedExamples.length || fields.example_image_urls.some(url => !savedExamples.includes(url)) ||
        (saved.cover_image_url || null) !== fields.cover_image_url || (saved.example_questions || null) !== fields.example_questions) {
        setRecreationAttachments(saved);
        throw new Error("일부 첨부가 저장되지 않았습니다. 저장된 첨부 목록을 확인해주세요.");
      }
      await loadContentV2();
      if (!adminRecreation.some(item => item.id === saved.id)) adminRecreation.push(saved);
      editContentV2("recreation", saved.id, false);
      alert(fields.is_active ? "레크레이션을 공개했습니다." : "비공개로 저장했습니다.");
    });
  }

  function bindForms(){
    $("#adminCommissionForm")?.addEventListener("submit",saveCommission); $("#adminPointForm")?.addEventListener("submit",adjustPoints); $("#adminCouponForm")?.addEventListener("submit",saveCoupon); $("#adminCampaignForm")?.addEventListener("submit",saveCampaign); $("#adminSocialForm")?.addEventListener("submit",saveSocial); $("#adminEventForm")?.addEventListener("submit",saveEvent); $("#adminCardForm")?.addEventListener("submit",saveCard); $("#adminPopupForm")?.addEventListener("submit",savePopup); $("#adminCommunityForm")?.addEventListener("submit",saveCommunityPost); $("#adminRecreationForm")?.addEventListener("submit",saveRecreation);
    $("#adminRecreationReset")?.addEventListener("click", resetRecreationForm);
    $("#adminDiscoverySearch")?.addEventListener("input", loadDiscovery);
    document.addEventListener("click",async(event)=>{ const tab=event.target.closest("[data-admin-content-tab]"); if(tab){ document.querySelectorAll("[data-admin-content-tab]").forEach(x=>x.classList.toggle("active",x===tab)); document.querySelectorAll("[data-admin-content-pane]").forEach(x=>x.hidden=x.dataset.adminContentPane!==tab.dataset.adminContentTab); return; } const edit=event.target.closest("[data-recreation-edit]"); if(edit){ editRecreation(edit.dataset.recreationEdit); return; } const update=event.target.closest("[data-admin-update]"); if(update){const [table,id,field,value]=update.dataset.adminUpdate.split(":");const parsed=value==="true"?true:value==="false"?false:value;const {error}=await client().from(table).update({[field]:parsed}).eq("id",id);if(error)alert(error.message);else loadContent();return;} const action=event.target.closest("[data-admin-delete]"); if(action&&confirm("이 항목을 삭제하시겠습니까?")){ const [table,id]=action.dataset.adminDelete.split(":"); const {error}=await client().from(table).delete().eq("id",id); if(error) alert(error.message); else loadContent(); } });
    $("#adminPointMemberSearch")?.addEventListener("input", filterPointMembers);
  }

  function filterPointMembers(){
    const query=$("#adminPointMemberSearch")?.value.trim().toLowerCase()||"";
    const rows=adminMembers.filter((p)=>[p.full_name,p.email,p.phone].some((value)=>String(value||"").toLowerCase().includes(query)));
    const select=$("#adminPointForm")?.userId;
    if(select) select.innerHTML=rows.map(p=>`<option value="${p.id}">${escapeHtml(p.full_name||p.email)} · ${escapeHtml(p.phone||"")}</option>`).join("")||'<option value="">검색 결과 없음</option>';
  }
  async function loadCommerce(){ requireAdmin(); const [settings,profiles,coupons,campaigns]=await Promise.all([client().from("platform_settings").select("setting_value").eq("setting_key","commission").maybeSingle(),client().from("profiles").select("id,email,full_name,phone").eq("role","user").order("created_at",{ascending:false}).limit(500),client().from("coupons").select("*").order("created_at",{ascending:false}),client().from("point_campaigns").select("*").order("created_at",{ascending:false})]); const value=settings.data?.setting_value||{}; adminMembers=profiles.data||[]; $("#adminCommissionForm").stayRate.value=Number(value.stay_rate||.035)*100; $("#adminCommissionForm").marketRate.value=Number(value.market_rate||.035)*100; filterPointMembers(); $("#adminCouponList").innerHTML=listRows(coupons.data||[],item=>`${item.code} · ${item.discount_type==="percent"?`${item.discount_value}%`:money(item.discount_value)} · ${new Date(item.ends_at).toLocaleDateString()}`,"coupons"); $("#adminCampaignList").innerHTML=listRows(campaigns.data||[],item=>`${item.name} · ${Number(item.reward_rate)*100}% · ${item.is_active?"활성":"중지"}`,"point_campaigns"); }
  async function saveCommission(event){event.preventDefault();const f=event.target;const {error}=await client().from("platform_settings").upsert({setting_key:"commission",setting_value:{stay_rate:Number(f.stayRate.value)/100,market_rate:Number(f.marketRate.value)/100},description:"베타 기본 중개 수수료",is_public:false,updated_by:window.motfCurrentProfile.id});alert(error?error.message:"기본 수수료를 저장했습니다.");}
  async function adjustPoints(event){event.preventDefault();const f=event.target;const {data,error}=await client().rpc("admin_adjust_points",{target_user_id:f.userId.value,adjustment:Number(f.amount.value),adjustment_reason:f.reason.value});alert(error?error.message:`반영 완료 · 현재 ${Number(data).toLocaleString()}P`);if(!error){f.amount.value="";f.reason.value="";}}
  async function saveCoupon(event){event.preventDefault();const f=event.target;const payload={code:f.code.value.trim().toUpperCase(),name:f.name.value.trim(),discount_type:f.discountType.value,discount_value:Number(f.discountValue.value),maximum_discount:Number(f.maximumDiscount.value)||null,minimum_order_amount:Number(f.minimumAmount.value)||0,total_usage_limit:Number(f.totalUsageLimit.value)||null,per_user_limit:Math.max(1,Number(f.perUserLimit.value)||1),applies_to:f.appliesTo.value,starts_at:new Date(f.startsAt.value).toISOString(),ends_at:new Date(f.endsAt.value).toISOString(),created_by:window.motfCurrentProfile.id};const {error}=await client().from("coupons").insert(payload);if(error)alert(error.message);else{event.target.reset();await loadCommerce();}}
  async function saveCampaign(event){event.preventDefault();const f=event.target;const {error}=await client().from("point_campaigns").insert({name:f.name.value.trim(),campaign_kind:"cashback",transaction_kind:f.kind.value,reward_rate:Number(f.rate.value)/100,max_points:Number(f.maxPoints.value)||null,starts_at:new Date(f.startsAt.value).toISOString(),ends_at:new Date(f.endsAt.value).toISOString(),created_by:window.motfCurrentProfile.id});if(error)alert(error.message);else{event.target.reset();await loadCommerce();}}
  async function loadDiscovery(){const {data,error}=await client().from("businesses").select("id,business_name,business_type,approval_status,is_featured,display_order,discovery_weight,commission_rate_override").order("display_order");const el=$("#adminDiscoveryList");if(error)return el.textContent=error.message;const query=$("#adminDiscoverySearch")?.value.trim().toLowerCase()||"";const rows=(data||[]).filter((b)=>String(b.business_name||"").toLowerCase().includes(query));el.innerHTML=rows.map(b=>`<article class="admin-control-row"><div><strong>${escapeHtml(b.business_name)}</strong><span>${b.business_type==="stay"?"숙소":"마트"} · ${escapeHtml(b.approval_status)}</span></div><label>노출 순서<input type="number" value="${b.display_order}" data-business-order="${b.id}"></label><label>랜덤 가중치<input type="number" min="0" max="10000" value="${b.discovery_weight}" data-business-weight="${b.id}"></label><label>개별 수수료(%)<input type="number" step="0.1" value="${b.commission_rate_override==null?"":Number(b.commission_rate_override)*100}" data-business-rate="${b.id}"></label><label class="admin-inline-check"><input type="checkbox" ${b.is_featured?"checked":""} data-business-featured="${b.id}">홈 추천</label><button class="secondary-btn" onclick="motfSaveBusinessDiscovery('${b.id}')">저장</button></article>`).join("")||'<div class="admin-control-empty">검색 결과가 없습니다.</div>';}
  window.motfSaveBusinessDiscovery=async function(id){const order=Number($(`[data-business-order="${id}"]`).value);const weight=Number($(`[data-business-weight="${id}"]`).value);const rateValue=$(`[data-business-rate="${id}"]`).value;const {error}=await client().rpc("admin_update_business_commerce",{target_business_id:id,commission_rate:rateValue===""?null:Number(rateValue)/100,featured:$(`[data-business-featured="${id}"]`).checked,target_display_order:order,target_discovery_weight:weight});alert(error?error.message:"노출 설정을 저장했습니다.");};
  async function loadContent(){const [events,cards,popups,recreation,community,social]=await Promise.all([client().from("platform_events").select("*").order("created_at",{ascending:false}),client().from("homepage_cards").select("*").order("sort_order"),client().from("popup_banners").select("*").order("created_at",{ascending:false}),client().from("recreation_activities").select("*").order("sort_order"),client().from("community_posts").select("*").order("created_at",{ascending:false}).limit(100),client().from("platform_settings").select("setting_value").eq("setting_key","social").maybeSingle()]);adminRecreation=recreation.data||[];$("#adminSocialForm").instagramUrl.value=social.data?.setting_value?.instagram_url||"";$("#adminEventList").innerHTML=managedRows(events.data||[],x=>`${x.title} · ${eventStatusLabel(x)} · ${new Date(x.starts_at).toLocaleString()}`,"platform_events",x=>`<button class="secondary-btn" data-admin-update="platform_events:${x.id}:status:${x.status==="closed"?"scheduled":"closed"}">${x.status==="closed"?"일정 자동화 재개":"신청 마감"}</button><button class="secondary-btn" data-admin-update="platform_events:${x.id}:status:completed">진행 종료</button>`);$("#adminCardList").innerHTML=managedRows(cards.data||[],x=>`${x.title} · ${x.placement} · ${x.is_active?"노출":"숨김"}`,"homepage_cards",x=>`<button class="secondary-btn" data-admin-update="homepage_cards:${x.id}:is_active:${!x.is_active}">${x.is_active?"숨기기":"노출하기"}</button>`);$("#adminPopupList").innerHTML=managedRows(popups.data||[],x=>`${x.title} · ${new Date(x.ends_at).toLocaleString()}까지`,"popup_banners",x=>`<button class="secondary-btn" data-admin-update="popup_banners:${x.id}:is_active:${!x.is_active}">${x.is_active?"중지":"노출"}</button>`);$("#adminCommunityList").innerHTML=managedRows(community.data||[],x=>`${x.title} · ${x.author_name} · ${x.is_hidden?"숨김":"공개"}`,"community_posts",x=>`<button class="secondary-btn" data-admin-update="community_posts:${x.id}:is_hidden:${!x.is_hidden}">${x.is_hidden?"공개":"숨기기"}</button>`);$("#adminRecreationList").innerHTML=managedRows(adminRecreation,x=>`${x.title} · ${playTypeLabel(x.play_type)} · ${x.is_active?"공개":"비공개"}`,"recreation_activities",x=>`<button class="secondary-btn" data-recreation-edit="${x.id}">수정</button><button class="secondary-btn" data-admin-update="recreation_activities:${x.id}:is_active:${!x.is_active}">${x.is_active?"비공개":"공개"}</button>`);}
  async function saveSocial(event){event.preventDefault();const url=event.target.instagramUrl.value.trim();const {error}=await client().from("platform_settings").upsert({setting_key:"social",setting_value:{instagram_url:url},description:"공식 소셜 채널",is_public:true,updated_by:window.motfCurrentProfile.id});alert(error?error.message:"공식 채널을 저장했습니다.");}
  function eventStatusLabel(item){const now=Date.now();if(item.status==="draft")return "임시저장";if(item.status==="completed"||now>=new Date(item.ends_at).getTime())return "진행 종료";if(item.status==="closed"||now>=new Date(item.application_closes_at).getTime()||item.application_count>=item.capacity)return "신청 마감";if(now>=new Date(item.application_opens_at).getTime())return "신청 중";return "곧 신청";}
  function playTypeLabel(value){return {icebreak:"아이스브레이킹",team:"팀전",solo:"개인전"}[value]||value;}
  async function withSubmitting(form, task){const button=form.querySelector('[type="submit"]');const old=button?.textContent;if(button){button.disabled=true;button.textContent="업로드 중...";}try{await task();}catch(error){console.error(error);alert(error.message||"저장하지 못했습니다.");}finally{if(button){button.disabled=false;button.textContent=old;}}}
  async function saveEvent(event){event.preventDefault();const f=event.target;await withSubmitting(f,async()=>{const poster=await uploadMedia(f.posterFile.files[0],"events");const gallery=await uploadMediaList(f.galleryFiles.files,"events");const slug=`${Date.now()}-${f.title.value.trim().replace(/\s+/g,"-").slice(0,24)}`;const {error}=await client().from("platform_events").insert({slug,title:f.title.value.trim(),short_description:f.shortDescription.value.trim(),description:f.description.value.trim()||null,poster_url:poster,gallery_urls:gallery,venue_name:f.venueName.value.trim()||null,starts_at:new Date(f.startsAt.value).toISOString(),ends_at:new Date(f.endsAt.value).toISOString(),application_opens_at:new Date(f.opensAt.value).toISOString(),application_closes_at:new Date(f.closesAt.value).toISOString(),price_per_person:Number(f.price.value),capacity:Number(f.capacity.value),google_form_url:f.formUrl.value.trim()||null,promo_video_url:f.promoVideoUrl.value.trim()||null,status:f.status.value,highlights:f.highlights.value.split("\n").map(x=>x.trim()).filter(Boolean),created_by:window.motfCurrentProfile.id});if(error)throw error;f.reset();await loadContent();alert("MOriginal을 저장했습니다.");});}
  async function saveCard(event){event.preventDefault();const f=event.target;await withSubmitting(f,async()=>{const image=await uploadMedia(f.imageFile.files[0],"homepage-cards");const {error}=await client().from("homepage_cards").insert({title:f.title.value.trim(),subtitle:f.subtitle.value.trim()||null,image_url:image,link_url:f.linkUrl.value.trim()||null,placement:f.placement.value,sort_order:Number(f.sortOrder.value)||100,created_by:window.motfCurrentProfile.id});if(error)throw error;f.reset();await loadContent();});}
  async function savePopup(event){event.preventDefault();const f=event.target;await withSubmitting(f,async()=>{const image=await uploadMedia(f.imageFile.files[0],"popups");const {error}=await client().from("popup_banners").insert({title:f.title.value.trim(),body:f.body.value.trim()||null,image_url:image,link_url:f.linkUrl.value.trim()||null,starts_at:new Date(f.startsAt.value).toISOString(),ends_at:new Date(f.endsAt.value).toISOString(),dismiss_days:Number(f.dismissDays.value)||1,created_by:window.motfCurrentProfile.id});if(error)throw error;f.reset();await loadContent();});}
  async function saveCommunityPost(event){event.preventDefault();const f=event.target;await withSubmitting(f,async()=>{const media=await uploadMediaList(f.mediaFiles.files,"community");const {error}=await client().from("community_posts").insert({author_id:window.motfCurrentProfile.id,author_name:"운영팀",board_key:f.board.value,title:f.title.value.trim(),body:f.body.value.trim(),media_urls:media});if(error)throw error;f.reset();await loadContent();alert("운영팀 게시글을 등록했습니다.");});}
  async function saveRecreation(event){event.preventDefault();const f=event.target;await withSubmitting(f,async()=>{const current=adminRecreation.find((item)=>item.id===f.activityId.value);const media=[...(current?.media_urls||[]),...await uploadMediaList(f.mediaFiles.files,"recreation")];const payload={title:f.title.value.trim(),summary:f.summary.value.trim(),people_min:Number(f.peopleMin.value)||null,people_max:Number(f.peopleMax.value)||null,spaces:Array.from(f.spaces.selectedOptions).map((item)=>item.value),play_type:f.playType.value,duration_minutes:Number(f.duration.value)||null,materials:f.materials.value.split(",").map((x)=>x.trim()).filter(Boolean),instructions:f.instructions.value.trim()||null,script_example:f.scriptExample.value.trim()||null,media_urls:media,is_active:f.isActive.checked,sort_order:Number(f.sortOrder.value)||100,created_by:window.motfCurrentProfile.id};const query=current?client().from("recreation_activities").update(payload).eq("id",current.id):client().from("recreation_activities").insert(payload);const {error}=await query;if(error)throw error;resetRecreationForm();await loadContent();alert("레크레이션을 저장했습니다.");});}
  function editRecreation(id){const item=adminRecreation.find((row)=>row.id===id);const f=$("#adminRecreationForm");if(!item||!f)return;f.activityId.value=item.id;f.title.value=item.title||"";f.summary.value=item.summary||"";f.peopleMin.value=item.people_min||"";f.peopleMax.value=item.people_max||"";f.playType.value=item.play_type;f.duration.value=item.duration_minutes||"";f.materials.value=(item.materials||[]).join(", ");f.instructions.value=item.instructions||"";f.scriptExample.value=item.script_example||"";f.sortOrder.value=item.sort_order||100;f.isActive.checked=Boolean(item.is_active);Array.from(f.spaces.options).forEach((option)=>{option.selected=(item.spaces||[]).includes(option.value);});f.scrollIntoView({behavior:"smooth",block:"start"});}
  function resetRecreationForm(){const f=$("#adminRecreationForm");if(!f)return;f.reset();f.activityId.value="";f.sortOrder.value=100;f.isActive.checked=true;}
  function listRows(items,label,table){return items.length?items.map(item=>`<article class="admin-control-row"><div><strong>${escapeHtml(label(item))}</strong><span>${escapeHtml(item.id)}</span></div><button class="motf-reject-action-btn" type="button" data-admin-delete="${table}:${item.id}">삭제</button></article>`).join(""):'<div class="admin-control-empty">등록된 항목이 없습니다.</div>';}
  function managedRows(items,label,table,actions){return items.length?items.map(item=>`<article class="admin-control-row admin-content-row"><div><strong>${escapeHtml(label(item))}</strong><span>${escapeHtml(item.id)}</span></div><div class="motf-admin-action-group">${actions(item)}<button class="motf-reject-action-btn" type="button" data-admin-delete="${table}:${item.id}">삭제</button></div></article>`).join(""):'<div class="admin-control-empty">등록된 항목이 없습니다.</div>';}
  void contentHtml;
  void bindForms;
})();
