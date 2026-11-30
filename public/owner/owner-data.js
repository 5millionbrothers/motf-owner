(function connectOwnerDirectoryData() {
  const originalSaveMypageData = window.saveMypageData;
  const originalRefreshMasterDataDisplays = window.refreshMasterDataDisplays;
  const originalRenderOrders = window.renderOrders;
  const originalRenderMasterOrders = window.renderMasterOrders;
  const originalSendChatMessage = window.sendChatMessage;
  const originalRenderMasterCases = window.renderMasterCases;
  let adminDirectoryProfiles = [];
  let adminDirectoryBusinesses = [];
  let adminDirectoryOfferings = [];
  let directorySearchBound = false;

  function syncPartnerTransactionsToMock() {
    mockData[currentOwnerType].orders = partnerTransactions.map(item => ({
      id: item.id, user: item.customerName, contactPhone: item.contactPhone,
      date: String(item.date || '').slice(0,10), target: item.target,
      price: Number(item.amount || 0), status: item.status,
      rejectReason: item.rejectReason || '', refundStatus: item.refundStatus || 'none',
      refundAmount: item.refundAmount || null,
    }));
  }

  const businessSelect = [
    "id",
    "owner_id",
    "business_type",
    "business_name",
    "representative_name",
    "phone",
    "business_number",
    "business_number_verification_status",
    "business_number_status_checked_at",
    "business_number_verified_at",
    "business_start_date",
    "address",
    "address_detail",
    "postal_code",
    "description",
    "short_description",
    "highlight_summary",
    "highlight_keys",
    "region",
    "cover_image_url",
    "gallery_image_urls",
    "facilities",
    "nearby_tags",
    "room_count",
    "bath_count",
    "shared_bathroom_count",
    "shared_bathroom_gender_separated",
    "shared_bathroom_note",
    "shoulder_season_ranges",
    "peak_season_ranges",
    "amenity_details",
    "extra_fees",
    "latitude",
    "longitude",
    "station_distance_m",
    "convenience_distance_m",
    "location_verified_at",
    "approval_status",
    "rejection_reason",
    "import_job_id",
    "market_open_time",
    "market_close_time_default",
    "market_close_time_friday",
    "market_close_time_saturday",
    "market_approval_minutes",
  ].join(", ");

  function client() {
    return window.motfSupabase;
  }

  async function syncCommissionSettings() {
    const { data, error } = await client().from("platform_settings")
      .select("setting_value")
      .eq("setting_key", "commission")
      .maybeSingle();
    if (error || !data?.setting_value) return;
    COMMISSION_RATES.stay = Number(data.setting_value.stay_rate || 0.035) * 100;
    COMMISSION_RATES.market = Number(data.setting_value.market_rate || 0.035) * 100;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function normalizeTimeValue(value, fallback) {
    const text = String(value || "").slice(0, 5);
    return /^\d{2}:\d{2}$/.test(text) ? text : fallback;
  }

  function readMarketPolicyFromBusiness(business = window.motfCurrentBusiness || {}) {
    return {
      openTime: normalizeTimeValue(business.market_open_time, "09:00"),
      closeTimeDefault: normalizeTimeValue(business.market_close_time_default, "19:00"),
      closeTimeFriday: normalizeTimeValue(business.market_close_time_friday, "20:00"),
      closeTimeSaturday: normalizeTimeValue(business.market_close_time_saturday, "20:00"),
      approvalMinutes: Math.max(10, Number(business.market_approval_minutes || 60)),
    };
  }

  function readMarketPolicyFromInputs() {
    return {
      market_open_time: normalizeTimeValue(document.getElementById("motfMarketOpenTime")?.value, "09:00"),
      market_close_time_default: normalizeTimeValue(document.getElementById("motfMarketCloseTimeDefault")?.value, "19:00"),
      market_close_time_friday: normalizeTimeValue(document.getElementById("motfMarketCloseTimeFriday")?.value, "20:00"),
      market_close_time_saturday: normalizeTimeValue(document.getElementById("motfMarketCloseTimeSaturday")?.value, "20:00"),
      market_approval_minutes: Math.max(10, Number(document.getElementById("motfMarketApprovalMinutes")?.value || 60)),
    };
  }

  function minutesFromTime(value) {
    const [hours, minutes] = normalizeTimeValue(value, "00:00").split(":").map(Number);
    return hours * 60 + minutes;
  }

  function setDateMinutes(date, minutes) {
    const next = new Date(date);
    next.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    return next;
  }

  function marketCloseMinutesForDate(date, policy) {
    const day = date.getDay();
    if (day === 5) return minutesFromTime(policy.closeTimeFriday);
    if (day === 6) return minutesFromTime(policy.closeTimeSaturday);
    return minutesFromTime(policy.closeTimeDefault);
  }

  function marketApprovalDeadline(orderCreatedAt, business = window.motfCurrentBusiness || {}) {
    const created = orderCreatedAt ? new Date(orderCreatedAt) : new Date();
    if (Number.isNaN(created.getTime())) return null;
    const policy = readMarketPolicyFromBusiness(business);
    const openMinutes = minutesFromTime(policy.openTime);
    const closeMinutes = marketCloseMinutesForDate(created, policy);
    const cutoffMinutes = Math.max(openMinutes, closeMinutes - policy.approvalMinutes);
    const createdMinutes = created.getHours() * 60 + created.getMinutes();

    if (createdMinutes < openMinutes) {
      return setDateMinutes(created, openMinutes + policy.approvalMinutes);
    }
    if (createdMinutes >= cutoffMinutes) {
      const nextBusinessDay = new Date(created);
      nextBusinessDay.setDate(nextBusinessDay.getDate() + 1);
      return setDateMinutes(nextBusinessDay, openMinutes + policy.approvalMinutes);
    }
    return new Date(created.getTime() + policy.approvalMinutes * 60 * 1000);
  }

  function relativeDeadlineText(deadline) {
    if (!deadline) return "";
    const diffMinutes = Math.ceil((deadline.getTime() - Date.now()) / 60000);
    if (diffMinutes <= 0) return `마감 초과 ${Math.abs(diffMinutes).toLocaleString("ko-KR")}분`;
    if (diffMinutes < 60) return `남은 시간 ${diffMinutes}분`;
    const hours = Math.floor(diffMinutes / 60);
    const minutes = diffMinutes % 60;
    return `남은 시간 ${hours}시간${minutes ? ` ${minutes}분` : ""}`;
  }

  function deadlineDateText(deadline) {
    if (!deadline) return "";
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);
    const sameDay = deadline.toDateString() === today.toDateString();
    const tomorrowDay = deadline.toDateString() === tomorrow.toDateString();
    const dayLabel = sameDay ? "오늘" : tomorrowDay ? "내일" : deadline.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric", weekday: "short" });
    return `${dayLabel} ${deadline.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  }

  function marketDeadlineHtml(createdAt, business = window.motfCurrentBusiness || {}) {
    const deadline = marketApprovalDeadline(createdAt, business);
    if (!deadline) return "";
    const overdue = deadline.getTime() < Date.now();
    return `<div class="motf-market-deadline ${overdue ? "is-overdue" : ""}"><i data-lucide="timer"></i><span>${escapeHtml(relativeDeadlineText(deadline))}</span><small>결정 기한 ${escapeHtml(deadlineDateText(deadline))}</small></div>`;
  }

  window.motfMarketApprovalDeadline = marketApprovalDeadline;
  window.motfMarketDeadlineHtml = marketDeadlineHtml;

  function normalizeBusinessRegion(region = "", address = "") {
    const regionText = String(region || "").trim();
    const locationText = `${regionText} ${String(address || "")}`.replace(/\s+/g, " ").trim();
    if (/가평군|가평\s*대성리|대성리/.test(locationText)) return "가평";
    if (/^[^\s]+군$/.test(regionText)) return regionText.slice(0, -1);
    if (/^[^\s]+시$/.test(regionText) && !/(특별시|광역시|특별자치시)$/.test(regionText)) return regionText.slice(0, -1);
    return regionText;
  }

  function setBusinessRegion(region = "", address = "") {
    const normalized = normalizeBusinessRegion(region, address);
    const input = document.getElementById("motfBusinessRegion");
    const display = document.getElementById("motfBusinessRegionDisplay");
    if (input) input.value = normalized;
    if (display) display.textContent = normalized || "주소를 검색하면 자동 설정됩니다.";
    return normalized;
  }

  let naverMapsPromise;
  let postcodePromise;
  const nearbyOptions = [
    { key: "river", label: "강가" },
    { key: "seaside", label: "바다" },
    { key: "valley", label: "계곡" },
    { key: "mountain", label: "산·숲" },
    { key: "quiet", label: "조용한 주변" },
    { key: "bus", label: "대형버스 진입" },
  ];
  let selectedNearbyTags = new Set();
  let extraFeeRows = [];
  let locationReferencePoints = [];

  function hasCoordinates(business) {
    if (business?.latitude == null || business?.longitude == null || business.latitude === "" || business.longitude === "") return false;
    return Number.isFinite(Number(business?.latitude)) && Number.isFinite(Number(business?.longitude));
  }

  function setLocationStatus(message, state = "pending") {
    const status = document.getElementById("motfBusinessLocationStatus");
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state;
  }

  function clearVerifiedLocation(message = "주소가 변경되었습니다. 위치를 다시 확인해주세요.") {
    const fields = document.getElementById("motfBusinessFields");
    if (!fields) return;
    delete fields.dataset.latitude;
    delete fields.dataset.longitude;
    delete fields.dataset.locationAddress;
    setLocationStatus(message, "pending");
  }

  function loadPostcodeApi() {
    if (window.daum?.Postcode) return Promise.resolve(window.daum);
    if (postcodePromise) return postcodePromise;
    postcodePromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-motf-postcode="true"]');
      if (existing) {
        existing.addEventListener("load", () => resolve(window.daum), { once: true });
        existing.addEventListener("error", () => reject(new Error("주소 검색 API를 불러오지 못했습니다.")), { once: true });
        return;
      }
      const script = document.createElement("script");
      script.dataset.motfPostcode = "true";
      script.src = "https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
      script.onload = () => resolve(window.daum);
      script.onerror = () => {
        postcodePromise = undefined;
        script.remove();
        reject(new Error("주소 검색 API를 불러오지 못했습니다."));
      };
      document.head.appendChild(script);
    });
    return postcodePromise;
  }

  async function openBusinessAddressSearch() {
    const daum = await loadPostcodeApi();
    new daum.Postcode({
      oncomplete(data) {
        const address = data.roadAddress || data.address || "";
        const postcode = data.zonecode || "";
        const region = normalizeBusinessRegion(data.sigungu || data.sido || "", address);
        const addressInput = document.getElementById("motfBusinessAddress");
        const postalInput = document.getElementById("motfBusinessPostalCode");
        const regionInput = document.getElementById("motfBusinessRegion");
        const detailInput = document.getElementById("motfBusinessAddressDetail");

        if (addressInput) addressInput.value = address;
        if (postalInput) postalInput.value = postcode;
        if (regionInput) regionInput.value = region;
        setBusinessRegion(region, address);
        detailInput?.focus();
        clearVerifiedLocation("주소가 선택되었습니다. 저장 시 지도 위치를 확인합니다.");
        window.setTimeout(() => verifyBusinessLocation().catch(() => {}), 0);
      },
    }).open();
  }

  window.motfOpenBusinessAddressSearch = () => {
    openBusinessAddressSearch().catch((error) => {
      alert(error.message || "주소 검색을 열지 못했습니다.");
    });
  };

  async function loadNaverGeocoder() {
    if (window.naver?.maps?.Service) return window.naver;
    if (naverMapsPromise) return naverMapsPromise;
    naverMapsPromise = (async () => {
      const response = await fetch("/api/map-config", { cache: "no-store" });
      if (!response.ok) throw new Error("지도 설정을 불러오지 못했습니다.");
      const { naverMapKeyId } = await response.json();
      if (!naverMapKeyId) throw new Error("네이버 지도 인증키가 설정되지 않았습니다.");
      await new Promise((resolve, reject) => {
        const existing = document.querySelector('script[data-motf-naver-geocoder="true"]');
        existing?.remove();
        const script = document.createElement("script");
        script.dataset.motfNaverGeocoder = "true";
        script.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(naverMapKeyId)}&submodules=geocoder`;
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(new Error("네이버 주소 검색 모듈을 불러오지 못했습니다."));
        };
        document.head.appendChild(script);
      });
      if (!window.naver?.maps?.Service) throw new Error("네이버 주소 검색 서비스를 사용할 수 없습니다.");
      return window.naver;
    })().catch((error) => {
      naverMapsPromise = undefined;
      throw error;
    });
    return naverMapsPromise;
  }

  async function geocodeAddress(address) {
    try {
      const { data: sessionData } = await client().auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (accessToken) {
        const response = await fetch("/api/geocode-address", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ address }),
        });
        const result = await response.json().catch(() => ({}));
        if (response.ok && Number.isFinite(Number(result.latitude)) && Number.isFinite(Number(result.longitude))) {
          return { latitude: Number(result.latitude), longitude: Number(result.longitude), matchedAddress: result.matchedAddress || address };
        }
      }
    } catch (error) {
      console.warn("Server geocoding fallback failed.", error);
    }
    const naver = await loadNaverGeocoder();
    return new Promise((resolve, reject) => {
      naver.maps.Service.geocode({ address }, (status, response) => {
        if (status !== naver.maps.Service.Status.OK) {
          reject(new Error(`주소 검색 요청에 실패했습니다. 네이버 지도 API 설정과 허용 도메인을 확인해주세요. (${status})`));
          return;
        }
        const result = response?.v2?.addresses?.[0];
        const latitude = Number(result?.y);
        const longitude = Number(result?.x);
        if (!result || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          reject(new Error("주소를 찾지 못했습니다. 도로명과 건물번호까지 입력해주세요."));
          return;
        }
        resolve({ latitude, longitude, matchedAddress: result.roadAddress || result.jibunAddress || address });
      });
    });
  }

  function setLocationReferenceStatus(message, state = "pending") {
    const status = document.getElementById("motfLocationReferenceStatus");
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state;
  }

  function renderLocationReferencePoints() {
    const list = document.getElementById("motfLocationReferenceList");
    const count = document.getElementById("motfLocationReferenceCount");
    if (!list || !count) return;
    count.textContent = `${locationReferencePoints.length}개`;
    if (!locationReferencePoints.length) {
      list.innerHTML = '<div class="location-reference-empty">등록된 기준 장소가 없습니다. 왼쪽에서 첫 장소를 등록해주세요.</div>';
      return;
    }
    list.innerHTML = locationReferencePoints.map((point) => {
      const typeLabel = point.reference_type === "station" ? "역" : "편의점";
      const regionLabel = point.region || "전 지역";
      const latitude = Number(point.latitude).toFixed(6);
      const longitude = Number(point.longitude).toFixed(6);
      return `<article class="location-reference-item ${point.is_active ? "" : "inactive"}">
        <div class="location-reference-item-main">
          <span class="location-reference-type ${point.reference_type}">${typeLabel}</span>
          <div><strong>${escapeHtml(point.name)}</strong><p>${escapeHtml(regionLabel)} · ${latitude}, ${longitude}</p></div>
        </div>
        <div class="location-reference-item-actions">
          <button type="button" class="ghost-btn" onclick="motfToggleLocationReference('${point.id}', ${!point.is_active})">${point.is_active ? "사용 중" : "사용 안 함"}</button>
          <button type="button" class="secondary-btn" onclick="motfEditLocationReference('${point.id}')">수정</button>
          <button type="button" class="ghost-btn danger" onclick="motfDeleteLocationReference('${point.id}')" aria-label="${escapeHtml(point.name)} 삭제" title="삭제"><i data-lucide="trash-2"></i></button>
        </div>
      </article>`;
    }).join("");
    window.lucide?.createIcons();
  }

  window.loadMotfLocationReferencePoints = async function loadMotfLocationReferencePoints() {
    const list = document.getElementById("motfLocationReferenceList");
    if (!list || !client() || window.motfCurrentProfile?.role !== "admin") return;
    list.innerHTML = '<div class="location-reference-empty">기준 장소를 불러오는 중입니다.</div>';
    const { data, error } = await client()
      .from("location_reference_points")
      .select("id, reference_type, name, region, latitude, longitude, is_active, created_at, updated_at")
      .order("reference_type", { ascending: true })
      .order("name", { ascending: true });
    if (error) {
      list.innerHTML = `<div class="location-reference-empty error">기준 장소를 불러오지 못했습니다.<small>${escapeHtml(error.message)}</small></div>`;
      return;
    }
    locationReferencePoints = data || [];
    renderLocationReferencePoints();
  };

  window.motfResetLocationReferenceForm = function resetLocationReferenceForm() {
    const form = document.getElementById("motfLocationReferenceForm");
    form?.reset();
    const id = document.getElementById("motfLocationReferenceId");
    const region = document.getElementById("motfLocationReferenceRegion");
    const title = document.getElementById("motfLocationReferenceFormTitle");
    if (id) id.value = "";
    if (region) region.value = "가평";
    if (title) title.textContent = "기준 장소 등록";
    setLocationReferenceStatus("주소를 검색하면 위도와 경도가 자동으로 입력됩니다.");
  };

  function applyLocationReferenceCoordinates(result) {
    const latitudeInput = document.getElementById("motfLocationReferenceLatitude");
    const longitudeInput = document.getElementById("motfLocationReferenceLongitude");
    const latitude = Number(result?.latitude);
    const longitude = Number(result?.longitude);
    if (!latitudeInput || !longitudeInput || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error("주소의 좌표를 입력칸에 반영하지 못했습니다.");
    }
    latitudeInput.value = latitude.toFixed(7);
    longitudeInput.value = longitude.toFixed(7);
    latitudeInput.setAttribute("value", latitudeInput.value);
    longitudeInput.setAttribute("value", longitudeInput.value);
    [latitudeInput, longitudeInput].forEach((input) => {
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  window.motfSearchLocationReferenceAddress = async function searchLocationReferenceAddress() {
    try {
      const daum = await loadPostcodeApi();
      new daum.Postcode({
        oncomplete(data) {
          const address = data.roadAddress || data.address || "";
          const region = document.getElementById("motfLocationReferenceRegion");
          const addressInput = document.getElementById("motfLocationReferenceAddress");
          if (addressInput) addressInput.value = address;
          if (region) region.value = normalizeBusinessRegion(data.sigungu || data.sido || "", address);
          setLocationReferenceStatus("주소에서 좌표를 찾는 중입니다...");
          geocodeAddress(address).then((result) => {
            applyLocationReferenceCoordinates(result);
            if (addressInput && result.matchedAddress) addressInput.value = result.matchedAddress;
            setLocationReferenceStatus(`좌표 확인 완료 · ${result.matchedAddress}`, "success");
          }).catch((error) => setLocationReferenceStatus(error.message || "좌표를 찾지 못했습니다.", "error"));
        },
      }).open();
    } catch (error) {
      setLocationReferenceStatus(error.message || "주소 검색을 열지 못했습니다.", "error");
    }
  };

  window.motfSaveLocationReference = async function saveLocationReference(event) {
    event?.preventDefault?.();
    if (!client() || window.motfCurrentProfile?.role !== "admin") return alert("관리자 계정으로 로그인해주세요.");
    const id = document.getElementById("motfLocationReferenceId")?.value || "";
    const latitude = Number(document.getElementById("motfLocationReferenceLatitude")?.value);
    const longitude = Number(document.getElementById("motfLocationReferenceLongitude")?.value);
    const name = document.getElementById("motfLocationReferenceName")?.value.trim() || "";
    if (!name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return alert("장소명과 좌표를 확인해주세요.");
    const payload = {
      reference_type: document.getElementById("motfLocationReferenceType")?.value || "station",
      name,
      region: normalizeBusinessRegion(
        document.getElementById("motfLocationReferenceRegion")?.value,
        document.getElementById("motfLocationReferenceAddress")?.value
      ) || null,
      latitude,
      longitude,
      is_active: Boolean(document.getElementById("motfLocationReferenceActive")?.checked),
    };
    setLocationReferenceStatus("기준 장소를 저장하는 중입니다...");
    const query = id
      ? client().from("location_reference_points").update(payload).eq("id", id)
      : client().from("location_reference_points").insert(payload);
    const { error } = await query;
    if (error) {
      setLocationReferenceStatus(error.message || "저장하지 못했습니다.", "error");
      return;
    }
    window.motfResetLocationReferenceForm();
    await window.loadMotfLocationReferencePoints();
    setLocationReferenceStatus("저장 완료 · 숙소별 최단거리가 자동으로 다시 계산됩니다.", "success");
  };

  window.motfEditLocationReference = function editLocationReference(id) {
    const point = locationReferencePoints.find((item) => item.id === id);
    if (!point) return;
    document.getElementById("motfLocationReferenceId").value = point.id;
    document.getElementById("motfLocationReferenceType").value = point.reference_type;
    document.getElementById("motfLocationReferenceName").value = point.name || "";
    document.getElementById("motfLocationReferenceRegion").value = point.region || "";
    document.getElementById("motfLocationReferenceAddress").value = "";
    document.getElementById("motfLocationReferenceLatitude").value = point.latitude;
    document.getElementById("motfLocationReferenceLongitude").value = point.longitude;
    document.getElementById("motfLocationReferenceActive").checked = Boolean(point.is_active);
    document.getElementById("motfLocationReferenceFormTitle").textContent = "기준 장소 수정";
    setLocationReferenceStatus("좌표를 직접 수정하거나 주소를 다시 검색할 수 있습니다.");
    document.getElementById("motfLocationReferenceForm")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  window.motfToggleLocationReference = async function toggleLocationReference(id, isActive) {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    const { error } = await client().from("location_reference_points").update({ is_active: Boolean(isActive) }).eq("id", id);
    if (error) return alert(error.message || "상태를 변경하지 못했습니다.");
    await window.loadMotfLocationReferencePoints();
  };

  window.motfDeleteLocationReference = async function deleteLocationReference(id) {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    const point = locationReferencePoints.find((item) => item.id === id);
    if (!confirm(`${point?.name || "이 기준 장소"}을 삭제하시겠습니까? 숙소 거리가 자동으로 다시 계산됩니다.`)) return;
    const { error } = await client().from("location_reference_points").delete().eq("id", id);
    if (error) return alert(error.message || "삭제하지 못했습니다.");
    window.motfResetLocationReferenceForm();
    await window.loadMotfLocationReferencePoints();
  };

  async function verifyBusinessLocation() {
    const fields = ensurePartnerFields();
    const addressInput = document.getElementById("motfBusinessAddress");
    const button = document.getElementById("motfVerifyBusinessLocationButton");
    const address = addressInput?.value.trim();
    if (!fields || !address) {
      setLocationStatus("주소를 먼저 입력해주세요.", "error");
      throw new Error("업장 주소를 입력해주세요.");
    }
    button?.setAttribute("disabled", "");
    setLocationStatus("주소 위치를 확인하는 중입니다...", "pending");
    try {
      const result = await geocodeAddress(address);
      fields.dataset.latitude = String(result.latitude);
      fields.dataset.longitude = String(result.longitude);
      fields.dataset.locationAddress = address;
      setLocationStatus(`위치 확인 완료 · ${result.matchedAddress}`, "success");
      return result;
    } catch (error) {
      delete fields.dataset.latitude;
      delete fields.dataset.longitude;
      delete fields.dataset.locationAddress;
      setLocationStatus(error.message || "주소 위치를 확인하지 못했습니다.", "error");
      throw error;
    } finally {
      button?.removeAttribute("disabled");
    }
  }

  window.motfVerifyBusinessLocation = () => verifyBusinessLocation().catch((error) => {
    alert(error.message || "주소 위치를 확인하지 못했습니다.");
  });

  window.motfVerifyBusinessNumber = async function verifyBusinessNumber() {
    const number = String(document.getElementById("motfBusinessNumber")?.value || "").replace(/\D/g, "");
    const startDate = String(document.getElementById("motfBusinessStartDate")?.value || "").replace(/\D/g, "");
    const representativeName = String(document.getElementById("motfRepresentativeName")?.value || "").trim();
    const status = document.getElementById("motfBusinessNumberStatus");
    const button = document.getElementById("motfVerifyBusinessNumberButton");
    if (number.length !== 10) {
      alert("사업자등록번호 숫자 10자리를 입력해주세요.");
      return;
    }
    if (startDate.length !== 8 || !representativeName) {
      alert("대표자명과 개업일자를 먼저 입력해주세요.");
      return;
    }
    const { data: sessionData } = await client().auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) throw new Error("로그인이 만료되었습니다.");
    if (status) status.textContent = "국세청 사업자 상태를 확인하는 중입니다.";
    button?.setAttribute("disabled", "disabled");
    try {
      const response = await fetch("/api/verify-business-number", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ businessNumber: number, startDate, representativeName, businessId: window.motfCurrentBusiness?.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "사업자 상태를 확인하지 못했습니다.");
      if (status) status.textContent = "국세청 등록정보와 일치하는 계속사업자로 인증되었습니다.";
    } catch (error) {
      const message = error.message || "사업자 상태를 확인하지 못했습니다.";
      if (status) status.textContent = message;
      alert(message);
    } finally {
      button?.removeAttribute("disabled");
    }
  };

  function ensurePartnerFields() {
    let fields = document.querySelector("#motfBusinessFields");
    populateOwnerAccountFields();
    if (fields) return fields;
    const editSection = document.querySelector("#panel-mypage .edit-section");
    if (!editSection) return null;

    fields = document.createElement("div");
    fields.id = "motfBusinessFields";
    fields.className = "motf-business-fields";
    fields.innerHTML = `
      <label>업장명
        <input id="motfBusinessName" maxlength="100" autocomplete="organization" />
      </label>
      <label>대표자명
        <input id="motfRepresentativeName" maxlength="50" autocomplete="name" />
      </label>
      <label>업장 연락처
        <input id="motfBusinessPhone" maxlength="30" autocomplete="off" />
        <small class="motf-field-status">이용자에게 공개할 업장 번호입니다. 계정 연락처·알림 수신번호와 별도로 관리됩니다.</small>
      </label>
      <label>사업자등록번호
        <span class="motf-address-search-row">
          <input id="motfBusinessNumber" maxlength="30" inputmode="numeric" placeholder="숫자 10자리" />
          <button type="button" id="motfVerifyBusinessNumberButton" class="motf-address-search-button" onclick="motfVerifyBusinessNumber()">사업자 인증</button>
        </span>
        <small id="motfBusinessNumberStatus" class="motf-field-status">국세청 무료 API로 대표자명·개업일자·영업 상태를 함께 확인합니다.</small>
      </label>
      <label>개업일자
        <input id="motfBusinessStartDate" type="date" />
        <small class="motf-field-status">사업자등록증에 적힌 개업연월일을 입력해주세요.</small>
      </label>
      <label>운영 지역
        <span id="motfBusinessRegionDisplay" class="motf-auto-region">주소를 검색하면 자동 설정됩니다.</span>
        <input id="motfBusinessRegion" type="hidden" />
        <small class="motf-field-status">선택한 주소의 행정구역을 기준으로 자동 분류됩니다.</small>
      </label>
      <label>우편번호
        <span class="motf-address-search-row">
          <input id="motfBusinessPostalCode" maxlength="12" readonly placeholder="주소 검색으로 입력" />
          <button type="button" class="motf-address-search-button" onclick="motfOpenBusinessAddressSearch()">
            <i data-lucide="search"></i> 주소 검색
          </button>
        </span>
      </label>
      <label class="motf-field-wide">업장 주소
        <input id="motfBusinessAddress" maxlength="250" autocomplete="street-address" readonly placeholder="주소 검색 버튼으로 도로명주소를 선택해주세요." />
      </label>
      <label class="motf-field-wide">상세주소
        <input id="motfBusinessAddressDetail" maxlength="120" autocomplete="address-line2" placeholder="건물명, 층, 호수 등 선택 입력" />
        <span class="motf-location-actions">
          <button type="button" id="motfVerifyBusinessLocationButton" class="motf-location-button" onclick="motfVerifyBusinessLocation()">
            <i data-lucide="map-pin"></i> 주소 위치 확인
          </button>
          <small id="motfBusinessLocationStatus" class="motf-location-status" data-state="pending">지도에 표시할 위치를 확인해주세요.</small>
        </span>
        <small class="motf-field-status">위치 확인은 도로명주소로만 진행하며 상세주소는 좌표 검색에 사용하지 않습니다.</small>
      </label>
    `;
    editSection.insertBefore(fields, editSection.firstElementChild);
    const addressInput = document.getElementById("motfBusinessAddress");
    addressInput?.addEventListener("input", () => {
      if (addressInput.value.trim() === fields.dataset.locationAddress) return;
      clearVerifiedLocation("주소가 변경되었습니다. 위치를 다시 확인해주세요.");
    });
    window.lucide?.createIcons();
    return fields;
  }

  function populateOwnerAccountFields() {
    const profile = window.motfCurrentProfile || {};
    const business = window.motfCurrentBusiness || {};
    const settlement = window.motfCurrentSettlementAccount || {};
    const marketPolicy = readMarketPolicyFromBusiness(business);
    const marketPolicyFields = document.getElementById("motfMarketOrderPolicyFields");
    if (marketPolicyFields) marketPolicyFields.hidden = business.business_type !== "market";
    const values = {
      motfOwnerUsername: profile.username || "",
      motfOwnerEmail: profile.email || "",
      motfOwnerPhone: profile.phone || "",
      motfSettlementBank: settlement.bank_name || "",
      motfSettlementAccount: settlement.account_number || "",
      motfSettlementHolder: settlement.account_holder || business.representative_name || profile.full_name || "",
      motfMarketOpenTime: marketPolicy.openTime,
      motfMarketCloseTimeDefault: marketPolicy.closeTimeDefault,
      motfMarketCloseTimeFriday: marketPolicy.closeTimeFriday,
      motfMarketCloseTimeSaturday: marketPolicy.closeTimeSaturday,
      motfMarketApprovalMinutes: String(marketPolicy.approvalMinutes),
    };
    const usernameInput = document.getElementById("motfOwnerUsername");
    if (usernameInput) usernameInput.readOnly = Boolean(profile.username);
    const usernameButton = document.getElementById("ownerUsernameSave");
    if (usernameButton) usernameButton.hidden = Boolean(profile.username);
    Object.entries(values).forEach(([id, value]) => {
      const input = document.getElementById(id);
      if (input && (id === "motfOwnerUsername" || id.startsWith("motfMarket") || input.dataset.profileId !== profile.id || !input.value)) input.value = value || "";
      if (input) input.dataset.profileId = profile.id || "";
    });
  }

  function updatePhotoPreview() {
    const preview = document.getElementById("motfPhotoUploadPreview");
    if (!preview) return;
    const target = window.motfGetCurrentPhotoTarget?.();
    const reuseButton = document.getElementById("motfReuseGalleryButton");
    if (reuseButton) reuseButton.hidden = target?.type !== "offering" || !(window.motfCurrentBusiness?.gallery_image_urls || []).length;
    const picker = document.getElementById("motfGalleryPicker");
    if (picker) picker.hidden = true;
    const urls = window.motfGetCurrentPhotoUrls?.() || [];
    if (!urls.length) {
      preview.classList.remove("active");
      preview.innerHTML = "";
      updatePhotoBulkActions();
      return;
    }
    preview.classList.add("active");
    preview.innerHTML = urls.map((url, index) => `<figure class="owner-photo-item" draggable="true" data-photo-index="${index}">
      <label class="owner-photo-select" title="사진 선택"><input type="checkbox" data-photo-select="${index}" aria-label="사진 ${index + 1} 선택"></label>
      <span class="owner-photo-drag" title="끌어서 순서 변경"><i data-lucide="grip-vertical"></i></span>
      <img src="${escapeHtml(url)}" alt="등록된 사진 ${index + 1}">
      <figcaption>${index === 0 ? "대표사진" : `사진 ${index + 1}`}</figcaption>
      <div class="owner-photo-actions">
        ${index > 0 ? `<button type="button" title="대표사진으로 지정" onclick="motfMakeCoverPhoto(${index})"><i data-lucide="star"></i></button>` : ""}
        <button type="button" title="앞으로 이동" onclick="motfMovePhoto(${index},-1)" ${index === 0 ? "disabled" : ""}><i data-lucide="chevron-left"></i></button>
        <button type="button" title="뒤로 이동" onclick="motfMovePhoto(${index},1)" ${index === urls.length - 1 ? "disabled" : ""}><i data-lucide="chevron-right"></i></button>
        <button type="button" class="danger" title="사진 삭제" onclick="motfRemovePhoto(${index})"><i data-lucide="trash-2"></i></button>
      </div>
    </figure>`).join("");
    bindPhotoSorting(preview);
    preview.querySelectorAll("[data-photo-select]").forEach((input) => input.addEventListener("change", () => {
      input.closest(".owner-photo-item")?.classList.toggle("is-selected", input.checked);
      updatePhotoBulkActions();
    }));
    updatePhotoBulkActions();
    window.lucide?.createIcons();
  }

  function updatePhotoBulkActions() {
    const actions = document.getElementById("motfPhotoBulkActions");
    const selected = document.querySelectorAll("#motfPhotoUploadPreview [data-photo-select]:checked").length;
    const count = document.getElementById("motfPhotoSelectedCount");
    if (count) count.textContent = String(selected);
    if (actions) actions.hidden = !(window.motfGetCurrentPhotoUrls?.() || []).length;
  }

  function bindPhotoSorting(preview) {
    let draggedIndices = [];
    let sweepActive = false;
    let sweepValue = true;
    const selectedIndices = () => [...preview.querySelectorAll("[data-photo-select]:checked")].map((input) => Number(input.dataset.photoSelect)).sort((a, b) => a - b);
    const applySweep = (card) => {
      const input = card?.querySelector("[data-photo-select]");
      if (!input || input.checked === sweepValue) return;
      input.checked = sweepValue;
      card.classList.toggle("is-selected", sweepValue);
      updatePhotoBulkActions();
    };
    preview.querySelectorAll("[data-photo-index]").forEach((card) => {
      const selector = card.querySelector(".owner-photo-select");
      card.addEventListener("click", (event) => {
        if (event.target.closest("button,input,label") || card.classList.contains("is-dragging")) return;
        const input = card.querySelector("[data-photo-select]");
        if (!input) return;
        input.checked = !input.checked;
        card.classList.toggle("is-selected", input.checked);
        updatePhotoBulkActions();
      });
      selector?.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        const input = selector.querySelector("input");
        sweepActive = true;
        sweepValue = !input.checked;
        applySweep(card);
        const stopSweep = () => { sweepActive = false; };
        window.addEventListener("pointerup", stopSweep, { once: true });
        window.addEventListener("pointercancel", stopSweep, { once: true });
      });
      card.addEventListener("pointerenter", () => { if (sweepActive) applySweep(card); });
      card.addEventListener("dragstart", (event) => {
        if (event.target.closest("button,input,label")) { event.preventDefault(); return; }
        const index = Number(card.dataset.photoIndex);
        const selected = selectedIndices();
        draggedIndices = selected.includes(index) && selected.length > 1 ? selected : [index];
        draggedIndices.forEach((item) => preview.querySelector(`[data-photo-index="${item}"]`)?.classList.add("is-dragging"));
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", draggedIndices.join(","));
      });
      card.addEventListener("dragend", () => {
        draggedIndices = [];
        preview.querySelectorAll(".is-dragging,.is-drag-over").forEach((item) => item.classList.remove("is-dragging", "is-drag-over"));
      });
      card.addEventListener("dragover", (event) => { event.preventDefault(); card.classList.add("is-drag-over"); });
      card.addEventListener("dragleave", () => card.classList.remove("is-drag-over"));
      card.addEventListener("drop", async (event) => {
        event.preventDefault();
        const targetIndex = Number(card.dataset.photoIndex);
        card.classList.remove("is-drag-over");
        if (!draggedIndices.length || draggedIndices.includes(targetIndex)) return;
        const urls = [...(window.motfGetCurrentPhotoUrls?.() || [])];
        const moving = draggedIndices.map((index) => urls[index]);
        const remaining = urls.filter((_, index) => !draggedIndices.includes(index));
        const removedBeforeTarget = draggedIndices.filter((index) => index < targetIndex).length;
        const insertionIndex = Math.max(0, targetIndex - removedBeforeTarget);
        remaining.splice(insertionIndex, 0, ...moving);
        try { await persistCurrentPhotoUrls(remaining); } catch (error) { console.error(error); alert("사진 순서를 저장하지 못했습니다."); }
      });
    });
  }

  window.motfToggleAllPhotos = function toggleAllPhotos() {
    const inputs = [...document.querySelectorAll("#motfPhotoUploadPreview [data-photo-select]")];
    const shouldSelect = inputs.some((input) => !input.checked);
    inputs.forEach((input) => { input.checked = shouldSelect; input.closest(".owner-photo-item")?.classList.toggle("is-selected", shouldSelect); });
    updatePhotoBulkActions();
  };

  window.motfRemoveSelectedPhotos = async function removeSelectedPhotos() {
    const selected = new Set([...document.querySelectorAll("#motfPhotoUploadPreview [data-photo-select]:checked")].map((input) => Number(input.dataset.photoSelect)));
    if (!selected.size || !confirm(`선택한 사진 ${selected.size}장을 목록에서 삭제할까요?`)) return;
    const urls = (window.motfGetCurrentPhotoUrls?.() || []).filter((_, index) => !selected.has(index));
    try { await persistCurrentPhotoUrls(urls); } catch (error) { console.error(error); alert("선택한 사진을 삭제하지 못했습니다."); }
  };

  window.motfRefreshPhotoPreview = updatePhotoPreview;

  window.motfOpenGalleryPicker = function openGalleryPicker() {
    const picker = document.getElementById("motfGalleryPicker");
    const target = window.motfGetCurrentPhotoTarget?.();
    const gallery = window.motfCurrentBusiness?.gallery_image_urls || [];
    if (!picker || target?.type !== "offering" || !gallery.length) return;
    const selected = new Set(window.motfGetCurrentPhotoUrls?.() || []);
    picker.innerHTML = `<div class="motf-gallery-picker-head"><strong>전체 갤러리에서 객실 사진 선택</strong><button type="button" class="secondary-btn" onclick="document.getElementById('motfGalleryPicker').hidden=true">닫기</button></div><div class="motf-gallery-picker-grid">${gallery.map((url, index) => `<label><input type="checkbox" value="${escapeHtml(url)}" ${selected.has(url) ? "checked" : ""}><img src="${escapeHtml(url)}" alt="갤러리 사진 ${index + 1}"></label>`).join("")}</div><button type="button" class="primary-btn" onclick="motfApplyGallerySelection()">선택 사진을 이 객실에 적용</button>`;
    picker.hidden = false;
  };

  window.motfApplyGallerySelection = async function applyGallerySelection() {
    const picker = document.getElementById("motfGalleryPicker");
    const gallery = new Set(window.motfCurrentBusiness?.gallery_image_urls || []);
    const existing = window.motfGetCurrentPhotoUrls?.() || [];
    const roomOnly = existing.filter((url) => !gallery.has(url));
    const selected = [...(picker?.querySelectorAll('input[type="checkbox"]:checked') || [])].map((input) => input.value);
    try {
      await persistCurrentPhotoUrls([...new Set([...selected, ...roomOnly])]);
      if (picker) picker.hidden = true;
    } catch (error) {
      console.error(error);
      alert("전체 갤러리 사진을 객실에 연결하지 못했습니다.");
    }
  };

  async function persistCurrentPhotoUrls(urls) {
    const business = window.motfCurrentBusiness;
    const target = window.motfGetCurrentPhotoTarget?.();
    if (!business || !target) return;
    window.motfReplaceCurrentPhotoUrls?.(urls);
    if (business.approval_status === "approved") {
      if (target.type === "business") {
        business.cover_image_url = urls[0] || null;
        business.gallery_image_urls = urls;
      }
      updatePhotoPreview();
      if (target.type === "offering") window.renderRoomPriceTable?.();
      return;
    }
    if (target.type === "business") {
      const result = await client().from("businesses")
        .update({ cover_image_url: urls[0] || null, gallery_image_urls: urls, updated_at: new Date().toISOString() })
        .eq("id", business.id)
        .select(businessSelect)
        .single();
      if (result.error) throw result.error;
      window.motfCurrentBusiness = result.data;
    } else {
      const result = await client().rpc("save_business_offerings", {
        target_business_id: business.id,
        items: window.motfReadOfferingsFromDashboard?.() || [],
      });
      if (result.error) throw result.error;
    }
    updatePhotoPreview();
    if (target.type === "offering") window.renderRoomPriceTable?.();
  }

  window.motfMovePhoto = async function movePhoto(index, direction) {
    const urls = [...(window.motfGetCurrentPhotoUrls?.() || [])];
    const nextIndex = index + direction;
    if (!urls[index] || nextIndex < 0 || nextIndex >= urls.length) return;
    [urls[index], urls[nextIndex]] = [urls[nextIndex], urls[index]];
    try { await persistCurrentPhotoUrls(urls); } catch (error) { console.error(error); alert("사진 순서를 저장하지 못했습니다."); }
  };
  window.motfMakeCoverPhoto = async function makeCoverPhoto(index) {
    const urls = [...(window.motfGetCurrentPhotoUrls?.() || [])];
    if (!urls[index]) return;
    urls.unshift(...urls.splice(index, 1));
    try { await persistCurrentPhotoUrls(urls); } catch (error) { console.error(error); alert("대표사진을 저장하지 못했습니다."); }
  };
  window.motfRemovePhoto = async function removePhoto(index) {
    const urls = [...(window.motfGetCurrentPhotoUrls?.() || [])];
    if (!urls[index] || !confirm("이 사진을 목록에서 삭제할까요?")) return;
    urls.splice(index, 1);
    try { await persistCurrentPhotoUrls(urls); } catch (error) { console.error(error); alert("사진을 삭제하지 못했습니다."); }
  };

  function renderNearbyChoices() {
    const area = document.getElementById("motfNearbyTagChoices");
    if (!area) return;
    area.innerHTML = nearbyOptions.map((item) => `<label class="owner-choice-chip ${selectedNearbyTags.has(item.key) ? "selected" : ""}"><input type="checkbox" value="${item.key}" ${selectedNearbyTags.has(item.key) ? "checked" : ""}><span>${item.label}</span></label>`).join("");
    area.querySelectorAll("input").forEach((input) => input.addEventListener("change", () => {
      if (input.checked) selectedNearbyTags.add(input.value); else selectedNearbyTags.delete(input.value);
      renderNearbyChoices();
    }));
  }

  function renderExtraFeeRows() {
    const area = document.getElementById("motfExtraFeeRows");
    if (!area) return;
    if (!extraFeeRows.length) extraFeeRows = [{ label: "", amount: null, detail: "", category: "optional" }];
    area.innerHTML = extraFeeRows.map((fee, index) => `<div class="owner-fee-row">
      <input value="${escapeHtml(fee.label || "")}" maxlength="40" placeholder="요금명 예: 바베큐장" data-fee-field="label" data-fee-index="${index}">
      <div class="money-input-wrap"><input value="${fee.amount ? Number(fee.amount).toLocaleString("ko-KR") : ""}" inputmode="numeric" placeholder="금액" data-fee-field="amount" data-fee-index="${index}"><span>원</span></div>
      <select data-fee-field="category" data-fee-index="${index}"><option value="optional" ${fee.category === "optional" ? "selected" : ""}>선택 요금</option><option value="confirmed" ${fee.category === "confirmed" ? "selected" : ""}>필수 요금</option><option value="onsite" ${fee.category === "onsite" ? "selected" : ""}>현장 확인</option></select>
      <input value="${escapeHtml(fee.detail || "")}" maxlength="100" placeholder="설명 예: 최대 30명" data-fee-field="detail" data-fee-index="${index}">
      <button type="button" class="icon-danger" onclick="motfRemoveExtraFeeRow(${index})" aria-label="요금 삭제"><i data-lucide="trash-2"></i></button>
    </div>`).join("");
    area.querySelectorAll("[data-fee-field]").forEach((input) => input.addEventListener("input", () => {
      const index = Number(input.dataset.feeIndex);
      const field = input.dataset.feeField;
      if (field === "amount") {
        const amount = Number(String(input.value).replace(/\D/g, "")) || null;
        extraFeeRows[index][field] = amount;
        input.value = amount ? amount.toLocaleString("ko-KR") : "";
      } else extraFeeRows[index][field] = input.value;
    }));
    window.lucide?.createIcons();
  }
  window.motfAddExtraFeeRow = () => { extraFeeRows.push({ label: "", amount: null, detail: "", category: "optional" }); renderExtraFeeRows(); };
  window.motfRemoveExtraFeeRow = (index) => { extraFeeRows.splice(index, 1); renderExtraFeeRows(); };

  async function uploadPhotoFiles(fileList) {
    const input = document.getElementById("motfPhotoUploadInput");
      const files = [...(fileList || [])];
      const business = window.motfCurrentBusiness;
      const profile = window.motfCurrentProfile;
      const target = window.motfGetCurrentPhotoTarget?.();
      if (!files.length || !business || !profile || !target) return;
      if (files.length > 100) {
        alert("사진은 한 번에 최대 100장까지 업로드할 수 있습니다.");
        input.value = "";
        return;
      }
      if (files.some((file) => !file.type.startsWith("image/"))) {
        alert("이미지 파일만 업로드할 수 있습니다.");
        input.value = "";
        return;
      }
      if (files.some((file) => file.size > 5 * 1024 * 1024)) {
        alert("사진은 한 장당 5MB 이하만 업로드할 수 있습니다.");
        input.value = "";
        return;
      }

      input.disabled = true;
      const uploadedUrls = [];
      for (const file of files) {
        const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const objectPath = `${profile.id}/${business.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await client().storage
          .from("catalog-images")
          .upload(objectPath, file, { cacheControl: "3600", upsert: false });
        if (uploadError) {
          console.error(uploadError);
          input.disabled = false;
          input.value = "";
          alert(`${file.name} 사진을 업로드하지 못했습니다.`);
          return;
        }
        const { data: publicData } = client().storage.from("catalog-images").getPublicUrl(objectPath);
        if (publicData?.publicUrl) uploadedUrls.push(publicData.publicUrl);
      }
      let saveError = null;

      if (target.type === "business") {
        const gallery = [...new Set([business.cover_image_url, ...(business.gallery_image_urls || []), ...uploadedUrls].filter(Boolean))];
        if (business.approval_status === "approved") {
          business.cover_image_url = gallery[0] || null;
          business.gallery_image_urls = gallery;
        } else {
          const result = await client().from("businesses")
            .update({ cover_image_url: gallery[0] || null, gallery_image_urls: gallery, updated_at: new Date().toISOString() })
            .eq("id", business.id)
            .select(businessSelect)
            .single();
          saveError = result.error;
          if (!saveError) window.motfCurrentBusiness = result.data;
        }
      } else {
        window.motfSetCurrentPhotoUrls?.(uploadedUrls);
        if (business.approval_status !== "approved") {
          const result = await client().rpc("save_business_offerings", {
            target_business_id: business.id,
            items: window.motfReadOfferingsFromDashboard?.() || [],
          });
          saveError = result.error;
        }
      }

      input.disabled = false;
      input.value = "";
      if (saveError) {
        console.error(saveError);
        alert("사진 주소를 업장 정보에 저장하지 못했습니다.");
        return;
      }
      updatePhotoPreview();
      if (target.type === "offering") window.renderRoomPriceTable?.();
      alert(business.approval_status === "approved"
        ? `${uploadedUrls.length}장의 사진을 추가했습니다. 변경 승인 요청을 보내야 이용자 화면에 반영됩니다.`
        : `${uploadedUrls.length}장의 사진을 비공개 초안에 저장했습니다.`);
  }

  function bindPhotoUpload() {
    const input = document.getElementById("motfPhotoUploadInput");
    const dropzone = document.getElementById("motfPhotoDropzone");
    if (!input || !dropzone || input.dataset.storageBound) return;
    input.dataset.storageBound = "true";
    input.addEventListener("change", () => uploadPhotoFiles(input.files));
    dropzone.addEventListener("click", (event) => { if (!event.target.closest("button")) input.click(); });
    dropzone.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); input.click(); } });
    ["dragenter", "dragover"].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add("is-drag-over"); }));
    ["dragleave", "drop"].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.remove("is-drag-over"); }));
    dropzone.addEventListener("drop", (event) => uploadPhotoFiles(event.dataTransfer?.files));
  }

  window.loadMotfPartnerBusiness = async function loadMotfPartnerBusiness(business) {
    if (!business || !window.motfHasBusinessPermission?.("listing")) return;
    ensurePartnerFields();
    const contactField = document.getElementById("motfBusinessPhone");
    if (contactField) contactField.dataset.businessId = business.id;
    populateOwnerAccountFields();
    if (window.motfIsBusinessRepresentative()) client().from("business_settlement_accounts")
      .select("business_id,bank_name,account_number,account_holder,updated_at")
      .eq("business_id", business.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (window.motfCurrentBusiness?.id !== business.id) return;
        if (error) return console.warn("Could not load settlement account.", error);
        window.motfCurrentSettlementAccount = data || null;
        const settlementValues = {
          motfSettlementBank: data?.bank_name || "",
          motfSettlementAccount: data?.account_number || "",
          motfSettlementHolder: data?.account_holder || business.representative_name || window.motfCurrentProfile?.full_name || "",
        };
        Object.entries(settlementValues).forEach(([id, value]) => {
          const input = document.getElementById(id);
          if (input) input.value = value;
        });
        window.motfRefreshPartnerOperations?.(true);
      });
    const values = {
      motfBusinessName: business.business_name,
      motfRepresentativeName: business.representative_name,
      motfBusinessPhone: business.phone,
      motfBusinessNumber: business.business_number,
      motfBusinessStartDate: business.business_start_date,
      motfBusinessRegion: business.region,
      motfBusinessPostalCode: business.postal_code,
      motfBusinessAddress: business.address,
      motfBusinessAddressDetail: business.address_detail,
      editDescInput: business.description,
      motfShortDescription: business.short_description,
      motfRoomCount: business.room_count,
      motfBathCount: business.bath_count,
      motfSharedBathCount: business.shared_bathroom_count,
      motfSharedBathNote: business.shared_bathroom_note,
    };
    Object.entries(values).forEach(([id, value]) => {
      const input = document.getElementById(id);
      if (input) input.value = value || "";
    });
    setBusinessRegion(business.region, business.address);
    const businessNumberStatus = document.getElementById("motfBusinessNumberStatus");
    if (businessNumberStatus) {
      businessNumberStatus.textContent = business.business_number_verification_status === "verified"
        ? "사업자등록번호 최종 인증이 완료되었습니다."
        : business.business_number_verification_status === "active_checked"
          ? "영업 중인 사업자로 확인되었습니다. 운영팀 서류 대조 후 최종 인증됩니다."
          : "국세청 영업 상태 확인 후 운영팀이 서류와 대조해 최종 인증합니다.";
    }
    const stayDetailFields = document.getElementById("motfStayDetailFields");
    if (stayDetailFields) stayDetailFields.hidden = business.business_type !== "stay";
    window.motfApplySeasonRangesToDashboard?.(
      business.shoulder_season_ranges || [],
      business.peak_season_ranges || []
    );
    const sharedBathSeparated = document.getElementById("motfSharedBathSeparated");
    if (sharedBathSeparated) sharedBathSeparated.checked = Boolean(business.shared_bathroom_gender_separated);
    window.motfApplyAmenityDetailsToDashboard?.(business.amenity_details || []);
    window.motfApplyHighlightKeysToDashboard?.(business.highlight_keys || []);
    selectedNearbyTags = new Set(business.nearby_tags || []);
    extraFeeRows = Array.isArray(business.extra_fees) ? business.extra_fees.map((item) => ({ ...item, category: item.category || "optional" })) : [];
    renderNearbyChoices();
    renderExtraFeeRows();
    const automaticDistances = document.getElementById("motfAutomaticDistances");
    if (automaticDistances) automaticDistances.innerHTML = [
      `<span>가까운 역: ${business.station_distance_m == null ? "기준 좌표 등록 후 자동 계산" : `${Number(business.station_distance_m).toLocaleString()}m`}</span>`,
      `<span>가까운 편의점: ${business.convenience_distance_m == null ? "기준 좌표 등록 후 자동 계산" : `${Number(business.convenience_distance_m).toLocaleString()}m`}</span>`,
    ].join("");
    const fields = document.getElementById("motfBusinessFields");
    if (fields && hasCoordinates(business)) {
      fields.dataset.latitude = String(business.latitude);
      fields.dataset.longitude = String(business.longitude);
      fields.dataset.locationAddress = business.address || "";
      setLocationStatus("저장된 지도 위치가 있습니다.", "success");
    } else if (fields) {
      delete fields.dataset.latitude;
      delete fields.dataset.longitude;
      delete fields.dataset.locationAddress;
      setLocationStatus("지도에 표시할 위치를 확인해주세요.", "pending");
    }
    bindPhotoUpload();
    updatePhotoPreview(business.cover_image_url || null);
    const loadOfferings = async () => {
      let offeringQuery = client().from("offerings")
        .select("id, name, description, price, max_people, min_people, base_people, extra_person_fee, unit, category, image_url, image_urls, sort_order, feature_summary, amenity_details, detail_sections, origin, nutrition_info, is_alcohol, stock_quantity, is_active, offseason_weekday_price, offseason_weekend_price, shoulder_weekday_price, shoulder_weekend_price, peak_weekday_price, peak_weekend_price, bathroom_count, bathroom_gender_separated, bathroom_note")
        .eq("business_id", business.id);
      offeringQuery = offeringQuery.is("retired_at", null);
      let result = await offeringQuery.order("sort_order");

      // Keep the operating portal usable while optional detail columns are being migrated.
      if (result.error) {
        result = await client().from("offerings")
          .select("id, name, description, price, max_people, min_people, unit, category, image_url, sort_order, is_active")
          .eq("business_id", business.id).is("retired_at", null)
          .order("sort_order");
      }

      if (result.error) {
        console.error("Failed to load offerings", result.error);
        throw new Error('객실·상품 정보를 불러오지 못했습니다. 저장된 로그인은 유지됩니다. 다시 연결해주세요.');
      }

      if (window.motfCurrentBusiness?.id !== business.id) return;
      const offerings = result.data || [];
      window.motfApplyOfferingsToDashboard?.(offerings);
      window.motfOfferingsLoadedBusinessId = business.id;
      updatePhotoPreview();
      const needsOnboarding = !business.region || !business.address || !business.description || !offerings.length;
      window.motfSetPartnerOnboarding?.(needsOnboarding);
      window.motfUpdateListingReviewUi?.();
    };
    await loadOfferings();
    window.motfApplyWorkspacePermissions?.();
  };

  window.saveMypageData = async function saveMypageDataToDatabase() {
    if (!window.motfHasBusinessPermission?.("listing")) return;
    const business = window.motfCurrentBusiness;
    if (!business || !client()) {
      return originalSaveMypageData?.();
    }
    if (window.motfOfferingsLoadedBusinessId !== business.id) {
      alert('객실·상품 정보를 먼저 불러와야 저장할 수 있습니다. 다시 연결해주세요.');
      return;
    }
    if (document.getElementById("motfBusinessPhone")?.dataset.businessId !== business.id) {
      alert("현재 업장 정보가 아직 준비되지 않았습니다. 새로고침 후 다시 저장해주세요.");
      return;
    }

    const seasonRanges = window.motfReadSeasonRangesFromDashboard?.() || { shoulder: [], peak: [] };
    const payload = {
      business_name: document.getElementById("motfBusinessName")?.value.trim(),
      representative_name: document.getElementById("motfRepresentativeName")?.value.trim(),
      phone: document.getElementById("motfBusinessPhone")?.value.trim() || null,
      business_number: document.getElementById("motfBusinessNumber")?.value.trim() || null,
      business_start_date: document.getElementById("motfBusinessStartDate")?.value || null,
      region: normalizeBusinessRegion(
        document.getElementById("motfBusinessRegion")?.value,
        document.getElementById("motfBusinessAddress")?.value
      ) || null,
      postal_code: document.getElementById("motfBusinessPostalCode")?.value.trim() || null,
      address: document.getElementById("motfBusinessAddress")?.value.trim() || null,
      address_detail: document.getElementById("motfBusinessAddressDetail")?.value.trim() || null,
      description: document.getElementById("editDescInput")?.value.trim() || null,
      short_description: document.getElementById("motfShortDescription")?.value.trim()
        || document.getElementById("editDescInput")?.value.trim().slice(0, 140)
        || null,
      highlight_keys: window.motfReadHighlightKeysFromDashboard?.() || [],
      facilities: window.motfReadFacilitiesFromDashboard?.() || [],
      nearby_tags: [...selectedNearbyTags],
      shared_bathroom_count: Number(document.getElementById("motfSharedBathCount")?.value || 0),
      shared_bathroom_gender_separated: Boolean(document.getElementById("motfSharedBathSeparated")?.checked),
      shared_bathroom_note: document.getElementById("motfSharedBathNote")?.value.trim() || null,
      shoulder_season_ranges: seasonRanges.shoulder,
      peak_season_ranges: seasonRanges.peak,
      amenity_details: window.motfReadAmenityDetailsFromDashboard?.() || [],
      extra_fees: extraFeeRows.filter((item) => item.label).map((item) => ({ label: item.label.trim(), amount: Number(item.amount) || null, detail: item.detail?.trim() || null, category: item.category || "optional" })),
      cover_image_url: business.cover_image_url || null,
      gallery_image_urls: business.gallery_image_urls || [],
      updated_at: new Date().toISOString(),
    };
    const settlementPayload = {
      business_id: business.id,
      bank_name: document.getElementById("motfSettlementBank")?.value.trim() || "",
      account_number: document.getElementById("motfSettlementAccount")?.value.replace(/[^0-9-]/g, "").trim() || "",
      account_holder: document.getElementById("motfSettlementHolder")?.value.trim() || "",
      updated_at: new Date().toISOString(),
    };
    const marketPolicyPayload = business.business_type === "market"
      ? { ...readMarketPolicyFromInputs(), updated_at: new Date().toISOString() }
      : null;
    const hasSettlementValue = window.motfIsBusinessRepresentative() && Boolean(settlementPayload.bank_name || settlementPayload.account_number || settlementPayload.account_holder);
    const savedSettlement = window.motfCurrentSettlementAccount || {};
    const settlementEdited = settlementPayload.bank_name !== (savedSettlement.bank_name || "")
      || settlementPayload.account_number !== (savedSettlement.account_number || "")
      || (Boolean(savedSettlement.account_holder) && settlementPayload.account_holder !== savedSettlement.account_holder);
    const settlementSkipped = settlementEdited && Boolean(settlementPayload.bank_name || settlementPayload.account_number)
      && !(hasSettlementValue && window.motfHasBusinessPermission("settlements"));
    const ownerPhoneDigits = (document.getElementById("motfOwnerPhone")?.value || "").replace(/[^0-9]/g, "");
    const ownerPhoneUnsaved = Boolean(ownerPhoneDigits) && ownerPhoneDigits !== String(window.motfCurrentProfile?.phone || "").replace(/[^0-9]/g, "");
    const saveNotes = () => [
      settlementSkipped ? "\n\n※ 정산 계좌는 저장되지 않았습니다. 업장 대표 계정으로 로그인해야 정산 계좌를 저장할 수 있어요." : "",
      ownerPhoneUnsaved ? "\n\n※ 계정 연락처는 이 버튼으로 저장되지 않아요. 연락처 칸 옆 '계정 연락처 저장' 버튼을 따로 눌러주세요." : "",
    ].join("");

    const offeringItems = (business.business_type === 'market' ? [] : window.motfReadOfferingsFromDashboard?.() || []).map((item, index) => ({
      ...item,
      name: String(item.name || "").trim() || `${business.business_type === "stay" ? "객실" : "상품"} ${index + 1}`,
      price: Math.max(0, Number(item.price) || 0),
    }));
    if (hasSettlementValue && (!settlementPayload.bank_name || !settlementPayload.account_number || !settlementPayload.account_holder)) {
      alert("정산 계좌를 등록하려면 은행, 계좌번호, 예금주를 모두 입력해주세요.");
      return;
    }
    const saveButton = document.querySelector('#panel-mypage button[onclick="saveMypageData()"]');
    const originalButtonHtml = saveButton?.innerHTML;
    if (saveButton) saveButton.disabled = true;
    try {
      if (saveButton) saveButton.textContent = "주소 확인 중...";
      const fields = ensurePartnerFields();
      if (payload.address) {
        const addressIsVerified = fields?.dataset.locationAddress === payload.address
          && Number.isFinite(Number(fields?.dataset.latitude))
          && Number.isFinite(Number(fields?.dataset.longitude));
        let location = addressIsVerified
          ? { latitude: Number(fields.dataset.latitude), longitude: Number(fields.dataset.longitude) }
          : null;
        if (!location) {
          try { location = await verifyBusinessLocation(); }
          catch (error) {
            console.warn("Draft location verification skipped", error);
            location = { latitude: business.latitude || null, longitude: business.longitude || null };
          }
        }
        payload.latitude = location.latitude;
        payload.longitude = location.longitude;
        payload.location_verified_at = location.latitude != null && location.longitude != null
          ? new Date().toISOString()
          : null;
      } else {
        payload.latitude = business.latitude || null;
        payload.longitude = business.longitude || null;
        payload.location_verified_at = business.location_verified_at || null;
      }

      if (saveButton) saveButton.textContent = "저장 중...";
      if (business.approval_status === "approved") {
        const [reviewResult, settlementResult, marketPolicyResult] = await Promise.all([
          client().rpc("submit_business_listing_review", {
            target_business_id: business.id,
            proposed_business: payload,
            proposed_offerings: offeringItems,
            requested_type: "listing_update",
          }),
          hasSettlementValue && window.motfHasBusinessPermission("settlements")
            ? client().from("business_settlement_accounts").upsert(settlementPayload, { onConflict: "business_id" })
            : Promise.resolve({ error: null }),
          marketPolicyPayload
            ? client().from("businesses").update(marketPolicyPayload).eq("id", business.id)
            : Promise.resolve({ error: null }),
        ]);
        if (reviewResult.error || settlementResult.error || marketPolicyResult.error) {
          throw reviewResult.error || settlementResult.error || marketPolicyResult.error;
        }
        if (hasSettlementValue && window.motfHasBusinessPermission("settlements")) window.motfCurrentSettlementAccount = settlementPayload;
        if (marketPolicyPayload) window.motfCurrentBusiness = { ...window.motfCurrentBusiness, ...marketPolicyPayload };
        alert("변경 승인 요청을 보냈습니다. 운영팀 승인 전까지 현재 공개 정보가 유지됩니다." + (hasSettlementValue && window.motfHasBusinessPermission("settlements") ? "\n\n정산 계좌는 승인과 상관없이 바로 저장됐습니다." : "") + saveNotes());
        await window.motfUpdateListingReviewUi?.();
        return;
      }
      const businessResult = await client().from("businesses")
        .update(payload)
        .eq("id", business.id)
        .select(businessSelect)
        .single();
      if (businessResult.error) throw businessResult.error;
      const [offeringResult, settlementResult, marketPolicyResult] = await Promise.all([
        offeringItems.length ? client().rpc("save_business_offerings", {
          target_business_id: business.id,
          items: offeringItems,
        }) : Promise.resolve({ error: null }),
        hasSettlementValue && window.motfHasBusinessPermission("settlements")
          ? client().from("business_settlement_accounts").upsert(settlementPayload, { onConflict: "business_id" })
          : Promise.resolve({ error: null }),
        marketPolicyPayload
          ? client().from("businesses").update(marketPolicyPayload).eq("id", business.id)
          : Promise.resolve({ error: null }),
      ]);
      if (offeringResult.error || settlementResult.error || marketPolicyResult.error) {
        throw offeringResult.error || settlementResult.error || marketPolicyResult.error;
      }
      await Promise.all([
        client().rpc("refresh_business_nearby_distances", { target_business_id: business.id }),
        client().rpc("refresh_business_highlights", { target_business_id: business.id }),
      ]);
      const refreshed = await client().from("businesses").select(businessSelect).eq("id", business.id).single();
      if (refreshed.error) throw refreshed.error;

      const data = refreshed.data;
      window.motfCurrentBusiness = data;
      if (hasSettlementValue && window.motfHasBusinessPermission("settlements")) window.motfCurrentSettlementAccount = settlementPayload;
      window.motfApplyBusinessToDashboard?.(data);
      window.motfSetPartnerOnboarding?.(false);
      alert("비공개 초안을 저장했습니다. 점검을 마치면 아래 등록 신청 버튼을 눌러주세요." + saveNotes());
      await window.motfUpdateListingReviewUi?.();
    } catch (error) {
      console.error(error);
      alert(error.message || "업장 정보를 저장하지 못했습니다. 잠시 후 다시 시도해주세요.");
    } finally {
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.innerHTML = originalButtonHtml;
        window.lucide?.createIcons();
      }
    }
  };

  function statusLabel(status) {
    return ({
      pending: "승인 대기",
      approved: "이용 중",
      rejected: "반려",
      suspended: "정지",
    })[status] || status;
  }

  function statusBadge(status) {
    const active = status === "approved";
    return `<span class="master-status-badge ${active ? "master-badge-active" : "master-badge-waiting"}">${escapeHtml(statusLabel(status))}</span>`;
  }

  function userAction(profile) {
    if (profile.status === "approved") {
      return `<button class="motf-reject-action-btn motf-admin-mini-btn" onclick="motfSetAccountStatus('${profile.id}', 'suspended', 'user')">이용 정지</button>`;
    }
    return `<button class="primary-btn motf-admin-mini-btn" onclick="motfSetAccountStatus('${profile.id}', 'approved', 'user')">이용 재개</button>`;
  }

  function partnerStatusAction(profile) {
    if (profile.status === "pending") {
      return `
        <div class="motf-admin-action-group">
          <button class="primary-btn motf-admin-mini-btn" onclick="motfSetAccountStatus('${profile.id}', 'approved', 'partner')">승인</button>
          <button class="motf-reject-action-btn motf-admin-mini-btn" onclick="motfSetAccountStatus('${profile.id}', 'rejected', 'partner')">거절</button>
        </div>
      `;
    }
    if (profile.status === "approved") {
      return `<button class="motf-reject-action-btn motf-admin-mini-btn" onclick="motfSetAccountStatus('${profile.id}', 'suspended', 'partner')">입점 정지</button>`;
    }
    return `<button class="primary-btn motf-admin-mini-btn" onclick="motfSetAccountStatus('${profile.id}', 'approved', 'partner')">입점 재개</button>`;
  }

  function partnerAction(profile, business, offerings) {
    if (business?.import_job_id && profile.status === "pending") {
      return `<button class="secondary-btn motf-admin-mini-btn" onclick="switchMasterPanel('master-listing-reviews')">심사 요청 확인</button>`;
    }
    const statusAction = partnerStatusAction(profile);
    if (!business) return statusAction;
    const businessOfferings = offerings.filter((item) => item.business_id === business.id);
    if (!businessOfferings.length) return statusAction;
    const hasActive = businessOfferings.some((item) => item.is_active);
    return `
      <div class="motf-admin-action-group">
        ${statusAction}
        <button class="secondary-btn motf-admin-mini-btn" onclick="motfToggleBusinessOfferings('${business.id}', ${hasActive ? "false" : "true"})">
          ${hasActive ? "상품 숨김" : "상품 공개"}
        </button>
      </div>
    `;
  }

  function renderUsers(profiles) {
    const body = document.getElementById("masterUserControlTableBody");
    if (!body) return;
    const query = document.getElementById("masterUserSearch")?.value.trim().toLowerCase() || "";
    const users = profiles.filter((profile) => profile.role === "user" && [profile.full_name, profile.username, profile.email, profile.phone, profile.organization]
      .some((value) => String(value || "").toLowerCase().includes(query)));
    if (!users.length) {
      body.innerHTML = '<tr class="motf-admin-empty-row"><td colspan="5">가입한 이용자가 없습니다.</td></tr>';
      return;
    }
    body.innerHTML = users.map((profile) => `
      <tr>
        <td><strong>${escapeHtml(profile.full_name || "이름 미등록")}</strong>${profile.is_test_account ? ' <span class="master-status-badge master-badge-waiting">내부 테스트</span>' : ""}<br><small>${escapeHtml(profile.username || profile.email || "카카오 계정")}</small></td>
        <td>${escapeHtml(profile.phone || "미등록")}</td>
        <td>${escapeHtml(profile.organization || "미등록")}</td>
        <td>${statusBadge(profile.status)}</td>
        <td>${userAction(profile)}${window.innerWidth >= 1024 ? `<button type="button" class="secondary-btn motf-admin-mini-btn" data-member-detail="${profile.id}">세부 내역</button>` : ''}</td>
      </tr>
    `).join("");
  }

  function renderPartners(profiles, businesses, offerings) {
    const body = document.getElementById("masterPartnerControlTableBody");
    if (!body) return;
    const query = document.getElementById("masterPartnerSearch")?.value.trim().toLowerCase() || "";
    const partners = profiles.filter((profile) => {
      if (profile.role !== "partner") return false;
      const business = businesses.find((item) => item.owner_id === profile.id);
      return [profile.full_name, profile.username, profile.email, profile.phone, business?.business_name, business?.business_number]
        .some((value) => String(value || "").toLowerCase().includes(query));
    });
    if (!partners.length) {
      body.innerHTML = '<tr class="motf-admin-empty-row"><td colspan="5">가입한 파트너가 없습니다.</td></tr>';
      return;
    }
    body.innerHTML = partners.map((profile) => {
      const business = businesses.find((item) => item.owner_id === profile.id);
      const businessOfferings = business ? offerings.filter((item) => item.business_id === business.id) : [];
      const type = business?.business_type === "market" ? "공판장" : "숙소";
      const locationState = hasCoordinates(business)
        ? '<small class="motf-map-state is-ready">지도 위치 확인됨</small>'
        : '<small class="motf-map-state is-missing">지도 위치 미등록</small>';
      return `
        <tr>
          <td><strong>${escapeHtml(business?.business_name || "업장정보 미등록")}</strong><br><small>${escapeHtml(profile.username || profile.email || "")}</small>${locationState}</td>
          <td>${escapeHtml(type)} · ${statusBadge(profile.status)}</td>
          <td>${escapeHtml(business?.business_number || "사업자번호 미등록")}</td>
          <td><span style="font-weight:700; color:var(--teal-dark);">${businessOfferings.length}개 상품</span></td>
          <td>${partnerAction(profile, business, offerings)}</td>
        </tr>
      `;
    }).join("");
    window.lucide?.createIcons();
  }

  window.loadMotfAdminDirectory = async function loadMotfAdminDirectory() {
    const profile = window.motfCurrentProfile;
    if (!client() || profile?.role !== "admin") return;

    const userHeaders = document.querySelectorAll("#panel-master-partners .master-admin-table:first-of-type thead th");
    ["회원", "연락처", "학교/소속", "상태", "관리"].forEach((label, index) => {
      if (userHeaders[index]) userHeaders[index].textContent = label;
    });
    const directoryTables = document.querySelectorAll("#panel-master-partners .master-admin-table");
    const partnerHeaders = directoryTables[1]?.querySelectorAll("thead th") || [];
    ["파트너사명", "업종/상태", "사업자 정보", "등록 상품", "심사 및 공개 관리"].forEach((label, index) => {
      if (partnerHeaders[index]) partnerHeaders[index].textContent = label;
    });

    const [profileResult, businessResult, offeringResult] = await Promise.all([
      client().from("profiles")
        .select("id, email, username, full_name, phone, organization, role, status, is_test_account, created_at")
        .order("created_at", { ascending: false }),
      client().from("businesses")
        .select(businessSelect)
        .order("created_at", { ascending: false }),
      client().from("offerings")
        .select("id, business_id, is_active").is("retired_at", null),
    ]);

    if (profileResult.error || businessResult.error || offeringResult.error) {
      console.error(profileResult.error || businessResult.error || offeringResult.error);
      const userBody = document.getElementById("masterUserControlTableBody");
      const partnerBody = document.getElementById("masterPartnerControlTableBody");
      if (userBody) userBody.innerHTML = '<tr class="motf-admin-empty-row"><td colspan="5">회원 정보를 불러오지 못했습니다.</td></tr>';
      if (partnerBody) partnerBody.innerHTML = '<tr class="motf-admin-empty-row"><td colspan="5">파트너 정보를 불러오지 못했습니다.</td></tr>';
      return;
    }

    const profiles = profileResult.data || [];
    adminDirectoryProfiles = profiles;
    adminDirectoryBusinesses = businessResult.data || [];
    adminDirectoryOfferings = offeringResult.data || [];
    renderUsers(adminDirectoryProfiles);
    renderPartners(adminDirectoryProfiles, adminDirectoryBusinesses, adminDirectoryOfferings);
    if (!directorySearchBound) {
      directorySearchBound = true;
      document.getElementById("masterUserSearch")?.addEventListener("input", () => renderUsers(adminDirectoryProfiles));
      document.getElementById("masterPartnerSearch")?.addEventListener("input", () => renderPartners(adminDirectoryProfiles, adminDirectoryBusinesses, adminDirectoryOfferings));
    }

    const localDateKey = (value) => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "";
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    };
    const todayKey = localDateKey(new Date());
    const newUsersToday = profiles.filter((profile) => profile.role === "user" && localDateKey(profile.created_at) === todayKey).length;
    const pendingPartners = profiles.filter((profile) => profile.role === "partner" && profile.status === "pending").length;
    const userStat = document.getElementById("m-stat-users");
    const partnerStat = document.getElementById("m-stat-pending-partners");
    if (userStat) userStat.textContent = `${newUsersToday.toLocaleString()}명`;
    if (partnerStat) partnerStat.textContent = `${pendingPartners.toLocaleString()}개 업체`;
  };

  window.motfToggleBusinessOfferings = async function motfToggleBusinessOfferings(businessId, active) {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    if (!confirm(active ? "이 업장의 상품을 이용자에게 공개할까요?" : "이 업장의 상품을 이용자 화면에서 숨길까요?")) return;
    const { error } = await client().rpc("set_business_offerings_active", {
      target_business_id: businessId,
      active,
    });
    if (error) {
      console.error(error);
      alert("상품 공개 상태를 변경하지 못했습니다.");
      return;
    }
    await window.loadMotfAdminDirectory();
    alert("상품 공개 상태가 변경되었습니다.");
  };

  window.motfSetAccountStatus = async function motfSetAccountStatus(userId, status, role) {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    const actionText = status === "approved" ? "승인 또는 이용 재개" : status === "suspended" ? "이용 정지" : "가입 거절";
    if (!confirm(`이 계정을 ${actionText} 처리하시겠습니까?`)) return;

    let error = null;
    if (role === "partner" && (status === "approved" || status === "rejected")) {
      let reason = null;
      if (status === "rejected") {
        reason = prompt("거절 사유를 입력해주세요.")?.trim();
        if (!reason) return;
      }
      ({ error } = await client().rpc("review_partner_application", {
        target_user_id: userId,
        decision: status,
        reason,
      }));
    } else {
      ({ error } = await client().rpc("set_account_status", {
        target_user_id: userId,
        new_status: status,
      }));
    }

    if (error) {
      console.error(error);
      alert("계정 상태를 변경하지 못했습니다.");
      return;
    }
    await window.loadMotfAdminDirectory();
    alert("계정 상태가 변경되었습니다.");
  };

  window.refreshMasterDataDisplays = function refreshMasterDataDisplaysWithDatabase(...args) {
    if (window.motfCurrentProfile?.role === "admin") {
      window.setTimeout(window.loadMotfAdminDirectory, 0);
      window.setTimeout(window.loadMotfAdminTransactions, 0);
      return;
    }
    return originalRefreshMasterDataDisplays?.apply(this, args);
  };

  let partnerTransactions = [];
  let adminTransactions = [];
  let adminSettlements = [];
  const transactionStatus = {
    pending: "확정 대기",
    confirmed: "확정",
    rejected: "거절",
    cancelled: "취소",
    completed: "완료",
  };
  const refundStatus = {
    required: "환불 예정",
    processing: "환불 처리 중",
    refunded: "환불 완료",
    failed: "환불 확인 필요",
  };
  function transactionDisplayStatus(item) {
    if (item.refundStatus && item.refundStatus !== "none") return refundStatus[item.refundStatus] || item.refundStatus;
    if (item.kind === "payment_intent" && ["in_progress", "expired"].includes(item.status)) return "결제 확인 필요";
    if (item.status === "virtual_account_issued") return "입금 대기";
    if (item.kind === "market" || item.sourceKind === "market") {
      return {
        pending: "승인 대기",
        confirmed: "주문 확정",
        completed: "픽업 완료",
        rejected: "주문 거절",
        cancelled: "주문 취소",
      }[item.status] || transactionStatus[item.status] || item.status;
    }
    return transactionStatus[item.status] || item.status;
  }

  function activePartnerOrderStatus() {
    const button = document.querySelector("#panel-orders .tab-btn.active");
    const source = button?.getAttribute("onclick") || "pending";
    if (source.includes("confirm")) return "confirmed";
    if (source.includes("past")) return "completed";
    if (source.includes("reject")) return "rejected";
    return "pending";
  }

  function transactionCard(item, admin = false) {
    const pending = item.status === "pending";
    const refundLabel = item.refundStatus && item.refundStatus !== "none" ? refundStatus[item.refundStatus] || item.refundStatus : "";
    const readOnlyPaymentIntent = item.kind === "payment_intent" || item.status === "virtual_account_issued";
    const marketLike = item.kind === "market" || item.sourceKind === "market";
    const confirmedLabel = marketLike ? "주문 확정" : "예약 확정";
    const marketStatus = { ...transactionStatus, pending: "승인 대기", confirmed: "주문 확정", completed: "픽업 완료", rejected: "주문 거절", cancelled: "주문 취소" };
    const deadlineHtml = pending && marketLike ? marketDeadlineHtml(item.createdAt || item.created_at, window.motfCurrentBusiness) : "";
    const actions = readOnlyPaymentIntent ? `
      <span class="master-status-badge master-badge-waiting">${transactionDisplayStatus(item)}</span>
    ` : pending ? `
      <div class="item-actions">
        <button class="mypage-btn" style="background:var(--olive-soft);color:var(--teal-dark);" onclick="motfProcessTransaction('${item.kind}','${item.id}','confirmed')">${admin ? "운영팀 " : ""}${marketLike ? "주문 확정" : "예약 확정"}</button>
        <button class="motf-reject-action-btn" onclick="motfProcessTransaction('${item.kind}','${item.id}','rejected')">${admin ? "운영팀 " : ""}거절</button>
      </div>
    ` : item.status === "confirmed" && admin ? `
      <div class="item-actions">
        <span class="master-status-badge master-badge-active">${confirmedLabel}</span>
        <button class="motf-reject-action-btn" onclick="motfProcessTransaction('${item.kind}','${item.id}','cancelled')">운영팀 취소·환불</button>
      </div>
    ` : `<div class="item-actions"><span class="master-status-badge ${["rejected", "cancelled"].includes(item.status) ? "master-badge-terminated" : "master-badge-active"}">${refundLabel || (marketLike ? marketStatus : transactionStatus)[item.status] || item.status}</span></div>`;
    return `
      <div class="item-card">
        <div style="flex:1;">
          <div style="font-size:12px;color:var(--teal);font-weight:700;margin-bottom:5px;">${escapeHtml(item.businessName)}</div>
          <h4>${escapeHtml(item.customerName)}</h4>
          <p>${escapeHtml(item.date)} · ${escapeHtml(item.target)} · ${Number(item.amount).toLocaleString()}원</p>
          ${item.contactPhone ? `<p><a href="tel:${escapeHtml(String(item.contactPhone).replace(/[^0-9+]/g,''))}">전화 문의 ${escapeHtml(item.contactPhone)}</a></p>` : ''}
          ${!admin && window.motfHasBusinessPermission?.('chat') ? `<button type="button" class="secondary-btn" onclick="motfOpenPartnerTransactionChat('${escapeHtml(item.id)}')">문의자와 채팅</button>` : ''}
          ${admin && !readOnlyPaymentIntent ? `<button type="button" class="secondary-btn" onclick="motfAdminReceiptFiles('${item.kind}','${escapeHtml(item.id)}')">영수증 PDF</button>` : ''}
          ${deadlineHtml}
          ${readOnlyPaymentIntent ? `<p>주문번호 ${escapeHtml(item.id)}${["in_progress", "expired"].includes(item.status) ? " · 결제 확인 전에는 예약을 확정하지 마세요. 운영팀에서 결제 복구로 확인할 수 있습니다." : ""}</p>` : ""}
          ${item.rejectReason ? `<p style="color:#b91c1c;">거절 사유: ${escapeHtml(item.rejectReason)}</p>` : ""}
          ${refundLabel ? `<p style="color:#b45309;">${escapeHtml(refundLabel)}${item.refundAmount ? ` · ${Number(item.refundAmount).toLocaleString()}원` : ""}</p>` : ""}
        </div>
        ${actions}
      </div>
    `;
  }

  window.motfAdminReceiptFiles = async function adminReceiptFiles(kind, id) {
    if (window.motfCurrentProfile?.role !== 'admin') return;
    const existing = document.getElementById('motfReceiptFilesDialog');
    if (existing?.open) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'motfReceiptFilesDialog';
    dialog.className = 'owner-receipt-dialog';
    dialog.setAttribute('aria-labelledby', 'motfReceiptFilesTitle');
    dialog.innerHTML = '<div class="owner-receipt-heading"><h2 id="motfReceiptFilesTitle">영수증 PDF</h2><form method="dialog"><button class="secondary-btn">닫기</button></form></div><div data-receipt-content role="status">실결제 내역을 확인하고 있습니다.</div>';
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    dialog.showModal();
    const content = dialog.querySelector('[data-receipt-content]');
    const {data, error} = await client().rpc('get_admin_settlement_receipt_target', {target_kind:kind,target_transaction_id:id});
    if (!dialog.open) return;
    const target = data?.[0];
    if (error || !target) {
      content.textContent = error ? '결제 정보를 조회하지 못했습니다. 잠시 후 다시 시도해주세요.' : '등록할 수 있는 실제 결제 내역이 없습니다.';
      return;
    }
    content.removeAttribute('role');
    const labels = {card:'카드 매출전표',cash:'현금영수증'};
    const bucket = client().storage.from('settlement-receipts');
    const attached = new Set(target.receipt_kinds || []);
    function render(message = '') {
      content.innerHTML = `<p><b>결제 주문번호</b> ${escapeHtml(target.order_id)} · ${escapeHtml(target.payment_method)} · ${Number(target.amount).toLocaleString('ko-KR')}원</p>
        <p>이 주문의 공식 PDF만 등록해주세요. 이용자가 결산 ZIP을 받을 때 함께 내려받습니다. 파일당 2MB까지 올릴 수 있습니다.</p>
        <form data-receipt-form class="owner-receipt-form"><label>문서 종류<select name="kind">${Object.entries(labels).map(([key,label])=>`<option value="${key}">${label}${attached.has(key) ? ' (등록됨)' : ''}</option>`).join('')}</select></label>
        <label>PDF 파일<input name="pdf" type="file" accept="application/pdf,.pdf" required></label>
        <button class="primary-btn" type="submit">등록</button></form>
        <div class="item-actions">${[...attached].filter(key => Object.hasOwn(labels,key)).map(key=>`<button type="button" class="secondary-btn" data-remove-receipt="${key}">${labels[key]} 첨부 제거</button>`).join('')}</div>
        <p role="status" data-receipt-status>${escapeHtml(message)}</p>`;
    }
    let busy = false;
    const setBusy = value => { busy = value; content.querySelectorAll('button, input, select').forEach(control => { control.disabled = value; }); };
    content.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      const form = event.target, key = form.elements.kind.value, file = form.elements.pdf.files[0];
      if (!file || !Object.hasOwn(labels,key)) return;
      if (attached.has(key) && !confirm('이미 등록된 PDF를 새 파일로 바꿀까요?')) return;
      setBusy(true);
      try {
        if (file.size > 2097152 || await file.slice(0,5).text() !== '%PDF-') throw new Error('2MB 이하의 PDF 파일만 등록할 수 있습니다.');
        const result = await bucket.upload(`${target.intent_id}/${key}.pdf`, file, {upsert:true,contentType:'application/pdf',cacheControl:'0'});
        if (result.error) throw new Error('영수증을 등록하지 못했습니다.');
        attached.add(key);
        render('영수증을 등록했습니다.');
      } catch (failure) { content.querySelector('[data-receipt-status]').textContent = failure.message; }
      finally { setBusy(false); }
    });
    content.addEventListener('click', async event => {
      const key = event.target.closest('[data-remove-receipt]')?.dataset.removeReceipt;
      if (busy || !attached.has(key) || !confirm('이 거래에서 영수증 PDF 첨부를 제거할까요?')) return;
      setBusy(true);
      try {
        const result = await bucket.remove([`${target.intent_id}/${key}.pdf`]);
        if (result.error) throw new Error('첨부 파일을 제거하지 못했습니다.');
        attached.delete(key);
        render('첨부를 제거했습니다.');
      } catch (failure) { content.querySelector('[data-receipt-status]').textContent = failure.message; }
      finally { setBusy(false); }
    });
    render();
  };

  function pendingIntentBusinessId(item = {}) {
    return String(item.business_id || item.draft?.business_id || item.draft?.businessId || "");
  }

  function pendingIntentTarget(item = {}) {
    const draft = item.draft || {};
    if (item.kind === "market") {
      const items = Array.isArray(draft.items) ? draft.items : [];
      const label = items
        .map((row) => `${row.item_name || row.name || "상품"} ${row.quantity || 1}개`)
        .join(", ");
      return label || item.order_name || "공판장 주문";
    }
    return draft.offering_name || item.order_name || "숙소 예약";
  }

  function marketPickupLabel(date, time) {
    return [date || "날짜 미기록", String(time || "").slice(0, 5)].filter(Boolean).join(" ");
  }

  function pendingIntentToTransaction(item = {}, businessName = "입금 대기") {
    const draft = item.draft || {};
    const issuedDate = String(item.virtual_account_issued_at || item.created_at || "").slice(0, 10);
    const customerName = draft.group_name
      ? `${draft.customer_name || "이용자"} (${draft.group_name})`
      : draft.customer_name || "이용자";
    return {
      kind: "payment_intent",
      sourceKind: item.kind,
      contactPhone: draft.contact_phone || "",
      id: item.order_id,
      businessId: pendingIntentBusinessId(item),
      businessName,
      customerName,
      createdAt: item.created_at || item.virtual_account_issued_at,
      created_at: item.created_at || item.virtual_account_issued_at,
      date: item.kind === "market"
        ? marketPickupLabel(draft.pickup_date, draft.pickup_time)
        : draft.event_date || issuedDate,
      target: pendingIntentTarget(item),
      amount: item.amount,
      status: item.status,
      rejectReason: "",
      refundStatus: "none",
      refundAmount: null,
    };
  }

  function blockSourceLabel(source) {
    return {
      manual: "수동 차단",
      pending_payment: "입금 대기",
      motf: "예약 확정",
      external_ical: "외부 일정",
      external_api: "외부 연동",
    }[source] || source || "-";
  }

  async function loadStayAvailabilityData(businessId = null) {
    if (!client()) return { offerings: [], blocks: [] };
    const cleanupResult = await client().rpc("release_expired_checkout_intents");
    if (cleanupResult.error) console.warn("Could not clean expired checkout holds.", cleanupResult.error);
    let offeringQuery = client()
      .from("offerings")
      .select("id, business_id, name, is_active, businesses(id, business_name, business_type)")
      .eq("is_active", true)
      .order("sort_order");
    let blockQuery = client()
      .from("stay_availability_blocks")
      .select("id, business_id, offering_id, start_date, end_date, source, note, status, offerings(name), businesses(business_name)")
      .eq("status", "active")
      .order("start_date", { ascending: true });

    if (businessId) {
      offeringQuery = offeringQuery.eq("business_id", businessId);
      blockQuery = blockQuery.eq("business_id", businessId);
    }

    const [offeringResult, blockResult] = await Promise.all([offeringQuery, blockQuery]);
    if (offeringResult.error || blockResult.error) {
      console.warn("Could not load stay availability data.", offeringResult.error || blockResult.error);
      return { offerings: [], blocks: [] };
    }

    return {
      offerings: (offeringResult.data || []).filter((item) => item.businesses?.business_type === "stay"),
      blocks: blockResult.data || [],
    };
  }

  function availabilityBoxHtml(scope, offerings, blocks) {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const options = offerings.length
      ? offerings.map((item) => `<option value="${item.id}">${escapeHtml(item.businesses?.business_name || "숙소")} · ${escapeHtml(item.name || "객실")}</option>`).join("")
      : '<option value="">등록된 숙소 객실 없음</option>';
    const rows = blocks.length
      ? blocks.map((block) => `<tr>
          <td>${escapeHtml(block.businesses?.business_name || "-")}</td>
          <td>${escapeHtml(block.offerings?.name || "-")}</td>
          <td>${escapeHtml(block.start_date)} ~ ${escapeHtml(block.end_date)}</td>
          <td>${escapeHtml(blockSourceLabel(block.source))}</td>
          <td>${escapeHtml(block.note || "-")}</td>
          <td>${block.source === "manual" ? `<button class="motf-reject-action-btn" style="padding:5px 9px;font-size:12px;" onclick="motfCancelAvailabilityBlock('${block.id}', '${scope}')">해제</button>` : '<span class="master-status-badge master-badge-waiting">자동</span>'}</td>
        </tr>`).join("")
      : '<tr class="motf-admin-empty-row"><td colspan="6">현재 활성화된 방막기 내역이 없습니다.</td></tr>';

    return `
      <div class="info-panel" style="margin-bottom:18px;">
        <div class="section-toolbar" style="margin-bottom:12px;">
          <h3 style="margin:0;">수기 예약·방 잡기</h3>
          <span>전화·외부 예약 또는 현장 오류 대응 시 객실과 기간을 골라 즉시 판매를 막습니다.</span>
        </div>
        <div class="admin-filter-row">
          <select id="${scope}AvailabilityOffering">${options}</select>
          <input id="${scope}AvailabilityStart" type="date" value="${today}" />
          <input id="${scope}AvailabilityEnd" type="date" value="${tomorrow}" />
          <input id="${scope}AvailabilityNote" placeholder="메모 예: 네이버 예약, 전화 예약" />
          <button class="primary-btn" type="button" onclick="motfCreateAvailabilityBlock('${scope}')">예약 잡기</button>
        </div>
        <table class="master-admin-table">
          <thead><tr><th>숙소</th><th>객실</th><th>기간</th><th>상태</th><th>메모</th><th>관리</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  async function loadMarketInventoryData(businessId = null) {
    if (!client() || !businessId) return [];
    const { data, error } = await client()
      .from("offerings")
      .select("id, business_id, name, description, price, unit, category, stock_quantity, is_active, image_url, updated_at, market_review_status, market_review_note, businesses(id, business_name, business_type)")
      .eq("business_id", businessId).is("retired_at", null)
      .order("sort_order");
    if (error) {
      console.warn("Could not load market inventory data.", error);
      return [];
    }
    return (data || []).filter((item) => item.businesses?.business_type === "market");
  }

  function marketInventoryBoxHtml(products) {
    const categories = [...new Set([...window.motfMarketCategories, ...products.map(item => item.category).filter(Boolean)])];
    const categoryLabel = (value) => value || "기타";
    const stockCardHtml = (item) => {
      const active = item.is_active !== false;
      const pending = item.market_review_status && item.market_review_status !== 'approved';
      const statusLabel = item.market_review_status === 'pending' ? '등록 심사 중' : item.market_review_status === 'rejected' ? '등록 반려' : active ? '판매 중' : '품절·숨김';
      const stockText = item.stock_quantity == null ? "재고 수량 미입력" : `${Number(item.stock_quantity).toLocaleString()}개`;
      return `<article class="motf-market-stock-card ${active ? "" : "is-sold-out"}" data-market-product-id="${item.id}">
        <div class="motf-market-stock-thumb">${item.image_url ? `<img src="${escapeHtml(item.image_url)}" alt="">` : '<i data-lucide="package"></i>'}</div>
        <div class="motf-market-stock-main">
          <div class="motf-market-stock-head">
            <strong>${escapeHtml(item.name || "상품명 미입력")}</strong>
            <span class="${active ? "master-status-badge master-badge-active" : "master-status-badge master-badge-terminated"}">${statusLabel}</span>
          </div>
          <p>${escapeHtml([item.category, item.unit, stockText].filter(Boolean).join(" · "))}</p>
          <small>${Number(item.price || 0).toLocaleString()}원${item.description ? ` · ${escapeHtml(String(item.description).slice(0, 60))}` : ""}</small>
          ${item.market_review_note ? `<small class="market-product-review-note">반려 사유: ${escapeHtml(item.market_review_note)}</small>` : ''}
        </div>
        <div class="motf-market-stock-actions">
          ${window.motfHasBusinessPermission?.('listing') ? `<button class="secondary-btn" type="button" data-edit-market-product="${item.id}"><i data-lucide="pencil"></i>편집</button><button class="secondary-btn" type="button" data-delete-market-product="${item.id}" data-product-version="${escapeHtml(item.updated_at || '')}"><i data-lucide="trash-2"></i>삭제</button>` : ''}
          ${pending || !window.motfHasBusinessPermission?.('availability') ? '' : `<button class="secondary-btn" type="button" ${active ? "" : "disabled"} onclick="motfSetMarketProductAvailability('${item.id}', false)">품절 처리</button><button class="primary-btn" type="button" ${active ? "disabled" : ""} onclick="motfSetMarketProductAvailability('${item.id}', true)">판매 재개</button>`}
        </div>
      </article>`;
    };
    const rows = products.length
      ? categories
          .map((category) => {
            const items = products.filter((item) => categoryLabel(item.category) === category);
            if (!items.length) return "";
            const activeCount = items.filter((item) => item.is_active !== false).length;
            return `<section class="motf-market-stock-category">
              <div class="motf-market-stock-category-head">
                <div>
                  <strong>${escapeHtml(category)}</strong>
                  <small>${items.length}개 상품 · 판매 중 ${activeCount}개</small>
                </div>
              </div>
              <div class="motf-market-stock-list">${items.map(stockCardHtml).join("")}</div>
            </section>`;
          })
          .join("")
      : '<div class="owner-empty-state"><i data-lucide="package-open"></i><p>등록된 상품이 없습니다. 상품 추가로 등록 심사를 요청해주세요.</p></div>';

    return `
      <div class="info-panel motf-market-inventory-panel">
        <div class="section-toolbar">
          <h3 style="margin:0;">상품 관리</h3>
          ${window.motfHasBusinessPermission?.('listing') ? '<button class="primary-btn" type="button" data-add-market-product><i data-lucide="plus"></i>상품 추가</button>' : ''}
          <span>상품 추가·편집·삭제와 재고·품절 상태를 한 곳에서 관리합니다.</span>
        </div>
        <label class="market-stock-search"><span>상품 검색</span><input type="search" data-market-stock-search placeholder="상품명·카테고리·판매 단위 검색" autocomplete="off"></label>
        <div class="motf-market-stock-category-list">${rows}</div>
        <p data-market-stock-empty hidden role="status">검색 조건에 맞는 상품이 없습니다.</p>
      </div>
    `;
  }

  async function renderAvailabilityManager(scope, businessId = null) {
    const canManageInventory = () => window.motfHasBusinessPermission?.("availability") ||
      (window.motfCurrentBusiness?.business_type === 'market' && window.motfHasBusinessPermission?.('listing'));
    if (scope === "partner" && !canManageInventory()) return;
    const targetId = scope === "master" ? "masterOrderListArea" : "orderListArea";
    const list = document.getElementById(targetId);
    if (!list) return;
    let box = document.getElementById(`${scope}AvailabilityManager`);
    if (!box) {
      box = document.createElement("div");
      box.id = `${scope}AvailabilityManager`;
      list.parentElement?.insertBefore(box, list);
    }
    if (scope === "partner" && window.motfCurrentBusiness?.business_type === "market") {
      const products = await loadMarketInventoryData(businessId);
      if (window.motfCurrentBusiness?.id !== businessId || !canManageInventory()) return;
      const previousSearch=box.dataset.businessId===businessId ? box.querySelector('[data-market-stock-search]')?.value || '' : '';
      box.dataset.businessId=businessId;
      box.innerHTML = marketInventoryBoxHtml(products);
      window.motfPcMarketInventoryMounted?.(box,products);
      const search=box.querySelector('[data-market-stock-search]');
      search.value=previousSearch;
      const filterProducts=()=>{
        const query=search.value.trim().toLocaleLowerCase('ko-KR');
        let count=0;
        box.querySelectorAll('.motf-market-stock-category').forEach(section=>{
          let matches=0;
          section.querySelectorAll('.motf-market-stock-card').forEach(card=>{card.hidden=!card.textContent.toLocaleLowerCase('ko-KR').includes(query);if(!card.hidden) matches++;});
          section.hidden=matches===0;
          if(!section.classList.contains('pc1023-product-hidden')) count+=matches;
        });
        box.querySelector('[data-market-stock-empty]').hidden=count>0 || !products.length;
      };
      search.addEventListener('input',filterProducts);
      if(box.motfStockFilter) box.removeEventListener('motf:stock-filter-change',box.motfStockFilter);
      box.motfStockFilter=filterProducts;
      box.addEventListener('motf:stock-filter-change',filterProducts);
      filterProducts();
      window.motfApplyAvailabilityCalendarData?.({ offerings: [], blocks: [] });
      window.lucide?.createIcons();
      return;
    }
    const { offerings, blocks } = await loadStayAvailabilityData(businessId);
    if (scope === "partner" && (window.motfCurrentBusiness?.id !== businessId || !window.motfHasBusinessPermission?.("availability"))) return;
    box.innerHTML = availabilityBoxHtml(scope, offerings, blocks);
    if (scope === "partner") window.motfApplyAvailabilityCalendarData?.({ offerings, blocks });
  }

  window.motfRenderAvailabilityManager = renderAvailabilityManager;

  window.motfSetMarketProductAvailability = async function motfSetMarketProductAvailability(offeringId, isActive) {
    if (!window.motfHasBusinessPermission?.("availability")) return;
    if (!client() || window.motfCurrentBusiness?.business_type !== "market") return;
    const message = isActive ? "이 상품을 다시 판매 상태로 바꿀까요?" : "이 상품을 품절·숨김 처리할까요?";
    if (!confirm(message)) return;
    const { error } = await client()
      .from("offerings")
      .update({ is_active: Boolean(isActive) })
      .eq("id", offeringId)
      .eq("business_id", window.motfCurrentBusiness.id);
    if (error) {
      console.error(error);
      alert(error.message || "상품 판매 상태를 변경하지 못했습니다.");
      return;
    }
    await renderAvailabilityManager("partner", window.motfCurrentBusiness.id);
    await window.motfRefreshPartnerOperations?.(true);
    alert(isActive ? "판매 재개 처리했습니다." : "품절·숨김 처리했습니다.");
  };

  window.motfOpenAvailabilityForDate = async function openAvailabilityForDate(date, offeringId = "") {
    if (!window.motfHasBusinessPermission?.("availability")) return;
    window.switchPanel?.("availability");
    await renderAvailabilityManager("partner", window.motfCurrentBusiness?.id);
    const start = document.getElementById("partnerAvailabilityStart");
    const end = document.getElementById("partnerAvailabilityEnd");
    const offering = document.getElementById("partnerAvailabilityOffering");
    const next = new Date(`${date}T00:00:00`);
    next.setDate(next.getDate() + 1);
    if (start) start.value = date;
    if (end) end.value = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
    if (offeringId && offering) offering.value = offeringId;
    document.getElementById("partnerAvailabilityManager")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  window.motfCreateAvailabilityBlock = async function motfCreateAvailabilityBlock(scope) {
    if (window.motfCurrentProfile?.role !== "admin" && !window.motfHasBusinessPermission?.("availability")) return;
    const offeringId = document.getElementById(`${scope}AvailabilityOffering`)?.value;
    const startDate = document.getElementById(`${scope}AvailabilityStart`)?.value;
    const endDate = document.getElementById(`${scope}AvailabilityEnd`)?.value;
    const note = document.getElementById(`${scope}AvailabilityNote`)?.value || "";
    if (!offeringId || !startDate || !endDate || startDate >= endDate) {
      alert("객실과 올바른 날짜 범위를 선택해주세요.");
      return;
    }
    const { error } = await client().rpc("create_stay_manual_block", {
      target_offering_id: offeringId,
      target_check_in: startDate,
      target_check_out: endDate,
      block_note: note,
    });
    if (error) {
      console.error(error);
      alert(error.message || "품절 처리에 실패했습니다.");
      return;
    }
    if (scope === "master") await renderAvailabilityManager("master", null);
    else await renderAvailabilityManager("partner", window.motfCurrentBusiness?.id);
    alert("선택한 기간이 품절 처리되었습니다.");
  };

  window.motfCancelAvailabilityBlock = async function motfCancelAvailabilityBlock(blockId, scope) {
    if (window.motfCurrentProfile?.role !== "admin" && !window.motfHasBusinessPermission?.("availability")) return;
    if (!confirm("이 수동 품절 처리를 해제할까요?")) return;
    const { error } = await client().rpc("cancel_stay_availability_block", {
      target_block_id: blockId,
    });
    if (error) {
      console.error(error);
      alert("품절 해제에 실패했습니다.");
      return;
    }
    if (scope === "master") await renderAvailabilityManager("master", null);
    else await renderAvailabilityManager("partner", window.motfCurrentBusiness?.id);
  };

  window.loadMotfPartnerTransactions = async function loadMotfPartnerTransactions(business = window.motfCurrentBusiness) {
    if (!client() || !business || !window.motfHasBusinessPermission?.("reservations")) return;
    await syncCommissionSettings();
    const table = business.business_type === "market" ? "market_orders" : "reservations";
    const fields = business.business_type === "market"
      ? "id, customer_name, contact_phone, pickup_date, pickup_time, total_amount, status, reject_reason, refund_status, refund_amount, created_at, market_order_items(item_name, quantity)"
      : "id, customer_name, contact_phone, group_name, event_date, offering_name, total_amount, status, reject_reason, refund_status, refund_amount, created_at";
    const { data, error } = await client().from(table).select(fields).is("launch_archived_at",null).eq("business_id", business.id).order("created_at", { ascending: false });
    if (window.motfCurrentBusiness?.id !== business.id || !window.motfHasBusinessPermission("reservations")) return;
    if (error) return console.error(error);
    await client().rpc("release_expired_checkout_intents");
    const { data: pendingIntents, error: pendingIntentError } = await client().rpc("list_launch_pending_payment_intents", {
      target_business_id: business.id,
    });
    if (pendingIntentError) console.warn("Could not load pending payment intents.", pendingIntentError);
    if (window.motfCurrentBusiness?.id !== business.id || !window.motfHasBusinessPermission("reservations")) return;
    const pendingPaymentRows = (pendingIntents || [])
      .filter((item) => item.kind === (business.business_type === "market" ? "market" : "stay"))
      .map((item) => pendingIntentToTransaction(item, item.business_name || business.business_name));
    partnerTransactions = [
      ...pendingPaymentRows,
      ...(data || []).map((item) => ({
      kind: business.business_type === "market" ? "market" : "stay",
      id: item.id,
      businessName: business.business_name,
      businessId: business.id,
      contactPhone: item.contact_phone || "",
      customerName: item.group_name ? `${item.customer_name} (${item.group_name})` : item.customer_name,
      createdAt: item.created_at,
      created_at: item.created_at,
      date: business.business_type === "market"
        ? marketPickupLabel(item.pickup_date, item.pickup_time)
        : item.event_date,
      target: business.business_type === "market"
        ? (item.market_order_items || []).map((row) => `${row.item_name} ${row.quantity}개`).join(", ")
        : item.offering_name,
      amount: item.total_amount,
      status: item.status,
      rejectReason: item.reject_reason,
      refundStatus: item.refund_status,
      refundAmount: item.refund_amount,
      })),
    ];
    syncPartnerTransactionsToMock();
    const active = partnerTransactions.filter((item) => !["rejected", "cancelled"].includes(item.status));
    const rawTotal = active.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const settled = active.filter((item) => item.status === "completed").reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const expected = active.filter((item) => ["pending", "confirmed"].includes(item.status)).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const rate = Number(COMMISSION_RATES[currentOwnerType] || 3.5) / 100;
    const values = {
      "rev-total-val": rawTotal,
      "rev-net-total-val": Math.floor(rawTotal * (1 - rate)),
      "rev-settled-val": Math.floor(settled * (1 - rate)),
      "rev-expected-val": Math.floor(expected * (1 - rate)),
    };
    if (window.motfHasBusinessPermission("settlements")) Object.entries(values).forEach(([id, value]) => {
      const node = document.getElementById(id);
      if (node) node.textContent = `${value.toLocaleString()}원`;
    });
    if (business.business_type === "stay" && window.motfHasBusinessPermission("availability")) {
      const availability = await loadStayAvailabilityData(business.id);
      window.motfApplyAvailabilityCalendarData?.(availability);
    } else {
      window.motfApplyAvailabilityCalendarData?.({ offerings: [], blocks: [] });
    }
    window.renderCalendar?.();
    window.renderOrders();
  };

  window.renderOrders = function renderDatabaseOrders() {
    if (!window.motfCurrentBusiness) return originalRenderOrders?.();
    const area = document.getElementById("orderListArea");
    if (!area) return;
    const activeStatus = activePartnerOrderStatus();
    const query = String(document.getElementById("ownerOrderSearch")?.value || "").trim().toLowerCase();
    const from = document.getElementById("ownerOrderDateFrom")?.value || "";
    const to = document.getElementById("ownerOrderDateTo")?.value || "";
    const rows = partnerTransactions.filter((item) => {
      const statusMatches = activeStatus === "pending"
        ? ["pending", "virtual_account_issued", "in_progress", "expired"].includes(item.status)
        : item.status === activeStatus;
      const date = String(item.date || "").slice(0, 10);
      const searchText = [item.businessName, item.customerName, item.target, item.id].join(" ").toLowerCase();
      return statusMatches
        && (!query || searchText.includes(query))
        && (!from || date >= from)
        && (!to || date <= to);
    });
    area.innerHTML = rows.length
      ? rows.map((item) => transactionCard(item)).join("")
      : '<p style="padding:24px;text-align:center;color:var(--muted);">조건에 맞는 실제 요청이 없습니다.</p>';
  };

  function downloadCsv(filename, rows) {
    const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  window.motfExportPartnerOrders = function exportPartnerOrders() {
    const query = String(document.getElementById("ownerOrderSearch")?.value || "").trim().toLowerCase();
    const from = document.getElementById("ownerOrderDateFrom")?.value || "";
    const to = document.getElementById("ownerOrderDateTo")?.value || "";
    const rows = partnerTransactions.filter((item) => {
      const date = String(item.date || "").slice(0, 10);
      const searchText = [item.businessName, item.customerName, item.target, item.id].join(" ").toLowerCase();
      return (!query || searchText.includes(query)) && (!from || date >= from) && (!to || date <= to);
    });
    if (!rows.length) return alert("내보낼 예약·주문 내역이 없습니다.");
    downloadCsv(`motf-${window.motfCurrentBusiness?.business_type === "market" ? "orders" : "reservations"}-${new Date().toISOString().slice(0, 10)}.csv`, [
      ["거래번호", "이용자", "이용일", "객실/상품", "금액", "상태", "환불상태"],
      ...rows.map((item) => [item.id, item.customerName, item.date, item.target, item.amount, transactionDisplayStatus(item), item.refundStatus || "none"]),
    ]);
  };

  window.loadMotfAdminTransactions = async function loadMotfAdminTransactions() {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    await syncCommissionSettings();
    const [businessResult, reservationResult, orderResult, intentResult] = await Promise.all([
      client().from("businesses").select("id, business_name, business_type"),
      client().from("reservations").select("id, business_id, customer_name, group_name, event_date, offering_name, total_amount, status, reject_reason, refund_status, refund_amount, created_at").is("launch_archived_at",null).order("created_at", { ascending: false }),
      client().from("market_orders").select("id, business_id, customer_name, pickup_date, pickup_time, total_amount, status, reject_reason, refund_status, refund_amount, created_at, market_order_items(item_name, quantity)").is("launch_archived_at",null).order("created_at", { ascending: false }),
      client().rpc("list_launch_pending_payment_intents", { target_business_id: null }),
    ]);
    if (businessResult.error || reservationResult.error || orderResult.error || intentResult.error) return console.error(businessResult.error || reservationResult.error || orderResult.error || intentResult.error);
    const businesses = businessResult.data || [];
    const nameOf = (id) => businesses.find((item) => item.id === id)?.business_name || "업장";
    adminTransactions = [
      ...(intentResult.data || []).filter((item) => item.kind !== "extra_charge").map((item) => pendingIntentToTransaction(item, nameOf(pendingIntentBusinessId(item)))),
      ...(reservationResult.data || []).map((item) => ({ kind:"stay", id:item.id, businessId:item.business_id, businessName:nameOf(item.business_id), customerName:item.group_name ? `${item.customer_name} (${item.group_name})` : item.customer_name, date:item.event_date, target:item.offering_name, amount:item.total_amount, status:item.status, rejectReason:item.reject_reason, refundStatus:item.refund_status, refundAmount:item.refund_amount })),
      ...(orderResult.data || []).map((item) => ({ kind:"market", id:item.id, businessId:item.business_id, businessName:nameOf(item.business_id), customerName:item.customer_name, date:marketPickupLabel(item.pickup_date, item.pickup_time), target:(item.market_order_items || []).map((row)=>`${row.item_name} ${row.quantity}개`).join(", "), amount:item.total_amount, status:item.status, rejectReason:item.reject_reason, refundStatus:item.refund_status, refundAmount:item.refund_amount })),
    ];
    const filter = document.getElementById("masterOrderPartnerFilter");
    if (filter) {
      const selected = filter.value || "all";
      filter.innerHTML = '<option value="all">전체 파트너</option>' + businesses.map((item) => `<option value="${item.id}">${escapeHtml(item.business_name)}</option>`).join("");
      filter.value = [...filter.options].some((option) => option.value === selected) ? selected : "all";
    }
    renderAdminTransactionSummary();
    window.renderMasterOrders();
    loadMotfAdminSettlements();
  };

  function renderAdminTransactionSummary() {
    const countedStatuses = new Set(["confirmed", "completed"]);
    const counted = adminTransactions.filter((item) => countedStatuses.has(item.status));
    const gmv = counted.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const fee = counted.reduce((sum, item) => sum + Math.floor(Number(item.amount || 0) * Number(COMMISSION_RATES[item.kind === "market" ? "market" : "stay"] || 3.5) / 100), 0);
    const gmvNode = document.getElementById("m-stat-gmv");
    const feeNode = document.getElementById("m-stat-fee");
    if (gmvNode) gmvNode.textContent = `${gmv.toLocaleString()}원`;
    if (feeNode) feeNode.textContent = `${fee.toLocaleString()}원`;

    const tracker = document.getElementById("masterTransactionTrackerBody");
    if (tracker) {
      tracker.innerHTML = adminTransactions.length
        ? adminTransactions.map((item) => {
            const itemFee = Math.floor(Number(item.amount || 0) * Number(COMMISSION_RATES[item.kind === "market" ? "market" : "stay"] || 3.5) / 100);
            return `<tr>
              <td>${escapeHtml(String(item.id).slice(0, 8).toUpperCase())}</td>
              <td>${escapeHtml(item.businessName)}</td>
              <td>${escapeHtml(item.customerName)}</td>
              <td>${Number(item.amount || 0).toLocaleString()}원</td>
              <td>${itemFee.toLocaleString()}원</td>
              <td>${escapeHtml(transactionDisplayStatus(item))}</td>
            </tr>`;
          }).join("")
        : '<tr class="motf-admin-empty-row"><td colspan="6">실제 거래 내역이 없습니다.</td></tr>';
    }

    const rejectTimeline = document.getElementById("masterRejectTimelineBody");
    if (rejectTimeline) {
      const rejected = adminTransactions.filter((item) => item.status === "rejected");
      rejectTimeline.innerHTML = rejected.length
        ? rejected.map((item) => `<tr>
            <td>${escapeHtml(item.businessName)}</td>
            <td>${escapeHtml(item.customerName)}</td>
            <td>${escapeHtml(item.target || "-")}</td>
            <td>${Number(item.amount || 0).toLocaleString()}원</td>
            <td>${escapeHtml(item.rejectReason || "사유 미입력")}</td>
          </tr>`).join("")
        : '<tr class="motf-admin-empty-row"><td colspan="5">거절된 실제 요청이 없습니다.</td></tr>';
    }

    const activeRevenueTab = document.querySelector("#panel-master-revenue .rev-menu-btn.active")?.id;
    renderAdminRevenue(activeRevenueTab === "m-rev-sub-2" ? "room" : activeRevenueTab === "m-rev-sub-3" ? "trend" : "period");
  }

  async function loadMotfAdminSettlements() {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    const { data, error } = await client().rpc("list_launch_admin_settlements");
    if (error) {
      console.warn("Could not load partner settlements.", error);
      adminSettlements = [];
    } else {
      adminSettlements = data || [];
    }
    renderMotfAdminSettlements();
  }

  function renderMotfAdminSettlements() {
    const body = document.getElementById("masterSettlementTableBody");
    if (!body) return;
    const pending = adminSettlements.filter((item) => item.status === "pending");
    const paid = adminSettlements.filter((item) => item.status === "paid");
    const gross = adminSettlements.reduce((sum, item) => sum + Number(item.gross_amount || 0), 0);
    const fee = adminSettlements.reduce((sum, item) => sum + Number(item.commission_amount || 0), 0);
    const rows = [...pending, ...paid];

    body.innerHTML = rows.length
      ? rows.map((item) => {
          const rate = `${(Number(item.commission_rate || 0) * 100).toFixed(0)}%`;
          const label = item.transaction_kind === "market" ? "공판장" : item.transaction_kind === "extra_charge" ? "숙소 추가금" : "숙소";
          const status = item.status === "paid"
            ? `<span class="master-status-badge master-badge-active">정산 완료</span>`
            : `<button class="primary-btn" style="padding:6px 12px; font-size:13px; background-color:#d97706;" onclick="motfMarkSettlementPaid('${item.id}')">정산 완료처리</button>`;
          return `<tr>
            <td><strong>${escapeHtml(item.business_name || "업장")}</strong><br><small>${label} · ${escapeHtml(item.customer_name || "-")} · ${escapeHtml(item.target_name || "-")}</small></td>
            <td>${rate}</td>
            <td>${Number(item.gross_amount || 0).toLocaleString()}원</td>
            <td style="color:#b91c1c;">${Number(item.commission_amount || 0).toLocaleString()}원</td>
            <td style="font-weight:700; color:var(--teal-dark);">${Number(item.payout_amount || 0).toLocaleString()}원</td>
            <td>${status}</td>
          </tr>`;
        }).join("")
      : '<tr class="motf-admin-empty-row"><td colspan="6">확정된 예약/주문 기준 정산 건이 아직 없습니다.</td></tr>';

    const gmvNode = document.getElementById("m-stat-gmv");
    const feeNode = document.getElementById("m-stat-fee");
    if (gmvNode) gmvNode.textContent = `${gross.toLocaleString()}원`;
    if (feeNode) feeNode.textContent = `${fee.toLocaleString()}원`;

  }

  window.motfMarkSettlementPaid = async function motfMarkSettlementPaid(id) {
    const note = prompt("정산 메모를 입력해주세요. 비워도 됩니다.") || "";
    const { error } = await client().rpc("mark_partner_settlement_paid", {
      target_settlement_id: id,
      payment_note: note,
    });
    if (error) {
      console.error(error);
      alert("정산 완료처리에 실패했습니다.");
      return;
    }
    await loadMotfAdminSettlements();
    alert("정산 완료로 처리했습니다.");
  };

  function renderAdminRevenue(tab) {
    const content = document.getElementById("masterRevenueSubContent");
    if (!content) return;
    ["m-rev-sub-1", "m-rev-sub-2", "m-rev-sub-3"].forEach((id, index) => {
      document.getElementById(id)?.classList.toggle("active", index === ["period", "room", "trend"].indexOf(tab));
    });

    const counted = adminTransactions.filter((item) => ["confirmed", "completed"].includes(item.status));
    if (!counted.length) {
      const titles = { period: "기간별 매출 조회", room: "업장별 매출 비중", trend: "매출 변동 추이" };
      content.innerHTML = `<h4>${titles[tab]}</h4><p style="color:var(--muted);">확정 또는 완료된 실제 거래가 아직 없습니다.</p>`;
      return;
    }

    if (tab === "room") {
      const totals = new Map();
      counted.forEach((item) => totals.set(item.businessName, (totals.get(item.businessName) || 0) + Number(item.amount || 0)));
      const grandTotal = [...totals.values()].reduce((sum, value) => sum + value, 0);
      content.innerHTML = `<h4>업장별 매출 비중</h4><div style="background:var(--warm);padding:16px;border-radius:8px;line-height:1.9;">${[...totals.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, total]) => `<div>${escapeHtml(name)}: <strong>${total.toLocaleString()}원</strong> (${((total / grandTotal) * 100).toFixed(1)}%)</div>`)
        .join("")}</div>`;
      return;
    }

    const monthly = new Map();
    counted.forEach((item) => {
      const month = String(item.date || "").slice(0, 7) || "날짜 미상";
      monthly.set(month, (monthly.get(month) || 0) + Number(item.amount || 0));
    });
    const rows = [...monthly.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const title = tab === "trend" ? "매출 변동 추이" : "기간별 매출 조회";
    content.innerHTML = `<h4>${title}</h4><div style="background:var(--warm);padding:16px;border-radius:8px;line-height:1.9;">${rows
      .map(([month, total]) => `<div>${escapeHtml(month)}: <strong>${total.toLocaleString()}원</strong></div>`)
      .join("")}</div>`;
  }

  window.switchMasterRevSub = function switchDatabaseMasterRevenue(tab) {
    renderAdminRevenue(tab);
  };

  window.renderMasterOrders = function renderDatabaseMasterOrders() {
    if (window.motfCurrentProfile?.role !== "admin") return originalRenderMasterOrders?.();
    const area = document.getElementById("masterOrderListArea");
    if (!area) return;
    renderAvailabilityManager("master", null);
    const businessFilter = document.getElementById("masterOrderPartnerFilter")?.value || "all";
    const rawStatus = document.getElementById("masterOrderStatusFilter")?.value || "all";
    const search = document.getElementById("masterOrderSearch")?.value.trim().toLowerCase() || "";
    const statusMap = { confirm:"confirmed", past:"completed", reject:"rejected" };
    const statusFilter = statusMap[rawStatus] || rawStatus;
    const pendingStatuses = new Set(["pending", "prepared", "virtual_account_issued", "waiting_for_deposit", "in_progress", "expired"]);
    const rows = adminTransactions.filter((item) => {
      const matchesBusiness = businessFilter === "all" || item.businessId === businessFilter;
      const matchesStatus = statusFilter === "all" || item.status === statusFilter || (statusFilter === "pending" && pendingStatuses.has(item.status));
      const matchesSearch = !search || [item.businessName, item.customerName, item.target, item.date, item.id]
        .some((value) => String(value || "").toLowerCase().includes(search));
      return matchesBusiness && matchesStatus && matchesSearch;
    });
    area.innerHTML = rows.length ? rows.map((item) => transactionCard(item, true)).join("") : '<p style="padding:24px;text-align:center;color:var(--muted);">조건에 맞는 실제 요청이 없습니다.</p>';
  };

  window.motfProcessTransaction = async function motfProcessTransaction(kind, id, status) {
    if (window.motfCurrentProfile?.role !== "admin" && !window.motfHasBusinessPermission?.("reservations")) return;
    let reason = null;
    if (["rejected", "cancelled"].includes(status)) {
      reason = prompt(status === "cancelled" ? "운영팀 취소 사유를 입력해주세요." : "거절 사유를 입력해주세요.")?.trim();
      if (!reason) return;
    }
    const confirmMessage = status === "confirmed"
      ? "이 요청을 확정할까요?"
      : status === "cancelled"
        ? "확정 예약을 취소하고 결제금과 사용 포인트를 전액 환불할까요?"
        : "이 요청을 거절할까요?";
    if (!confirm(confirmMessage)) return;
    if (["rejected", "cancelled"].includes(status)) {
      const { data: sessionData } = await client().auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) return alert("로그인이 만료되었습니다. 다시 로그인해주세요.");
      let response = await fetch("/api/refund-transaction", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ kind, id, reason, action: status === "cancelled" ? "cancel" : "reject" }),
      });
      let result = await response.json().catch(() => null);
      if (result?.code === "REFUND_ACCOUNT_REQUIRED") {
        const bankCode = prompt("고객에게 확인한 환불 은행코드 3자리를 입력해주세요.");
        if (bankCode == null) return;
        const accountNumber = prompt("고객 환불 계좌번호를 입력해주세요.");
        if (accountNumber == null) return;
        const holderName = prompt("고객 환불계좌 예금주를 입력해주세요.");
        if (holderName == null) return;
        response = await fetch("/api/refund-transaction", { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ kind, id, reason, action: status === "cancelled" ? "cancel" : "reject", refundAccount: { bankCode: bankCode.trim(), accountNumber: accountNumber.replace(/\D/g, ""), holderName: holderName.trim() } }) });
        result = await response.json().catch(() => null);
      }
      if (window.motfCurrentProfile?.role === "admin") await window.loadMotfAdminTransactions();
      else await window.loadMotfPartnerTransactions();
      if (!response.ok || !result?.ok) {
        return alert(result?.message || "취소 결과를 확인하지 못했습니다. 중복 요청하지 말고 관리자에게 문의해주세요.");
      }
      alert(result.message || "상태 변경 및 자동 환불이 처리되었습니다.");
      return;
    }
    const functionName = kind === "market" ? "set_market_order_status" : "set_reservation_status";
    const args = kind === "market"
      ? { target_order_id:id, new_status:status, reason }
      : { target_reservation_id:id, new_status:status, reason };
    const { error } = await client().rpc(functionName, args);
    if (error) return alert("요청 상태를 변경하지 못했습니다.");
    if (window.motfCurrentProfile?.role === "admin") await window.loadMotfAdminTransactions();
    else await window.loadMotfPartnerTransactions();
    alert("요청 상태가 변경되었습니다.");
  };

  window.motfReconcilePayment = async function motfReconcilePayment(event) {
    event?.preventDefault();
    if (window.motfCurrentProfile?.role !== "admin") return alert("운영자 권한이 필요합니다.");
    const form = event?.target || document.getElementById("masterPaymentRecoveryForm");
    const orderId = String(form?.orderId?.value || "").trim();
    if (!orderId) return alert("모티프 결제 주문번호를 입력해주세요.");
    if (!confirm(`${orderId}\n원결제 상태를 조회하고 예약·주문·환불 내역을 확인할까요?`)) return;
    const button = form.querySelector('[type="submit"]');
    const original = button?.textContent;
    if (button) { button.disabled = true; button.textContent = "결제 조회 중..."; }
    try {
      const { data } = await client().auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("로그인이 만료되었습니다.");
      const response = await fetch("/api/admin/reconcile-payment", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) throw new Error(result?.message || "결제·예약 복구에 실패했습니다.");
      form.reset();
      await window.loadMotfAdminTransactions();
      alert(result.message || "결제·예약 복구가 완료되었습니다.");
    } catch (error) {
      alert(error.message || "결제·예약 복구에 실패했습니다.");
    } finally {
      if (button) { button.disabled = false; button.textContent = original; }
    }
  };

  let adminChatBusinesses = [];
  let adminChatConversations = [];
  let chatReloadTimer = 0;
  let partnerPresenceTimer = 0;
  let partnerPresenceConversationId = "";
  let partnerChatLoadVersion = 0;
  let pendingChatLink = new URLSearchParams(window.location.search).get("conversationId") || "";

  function mapMessages(messages = [], support = false, visibleFrom = null) {
    return [...messages]
      .filter(message => !visibleFrom || new Date(message.created_at).getTime() >= new Date(visibleFrom).getTime())
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
      .map((message) => ({
        id: message.id,
        type: support ? (message.sender_role === "admin" ? "in" : "out") : (message.sender_role === "user" ? "in" : "out"),
        role: message.sender_role,
        senderName: message.sender_name || "",
        text: message.body,
        createdAt: message.created_at,
        readAt: message.read_at || null,
      }));
  }

  function selectedPartnerConversationId() {
    const conversationId = mockData[currentOwnerType]?.chats
      ?.find((item) => (item.conversationId || item.user) === currentSelectedChatUser || item.user === currentSelectedChatUser)
      ?.conversationId || "";
    return conversationId;
  }

  function isPartnerChatVisible() {
    return window.motfPortalActive && window.motfHasBusinessPermission?.("chat")
      && currentActivePanel === "chat"
      && document.visibilityState === "visible"
      && Boolean(selectedPartnerConversationId());
  }

  async function setPartnerPresence(conversationId, isActive) {
    if (!client() || !conversationId) return;
    const { error } = await client().rpc("set_chat_presence", {
      target_conversation_id: conversationId,
      is_active: isActive,
    });
    if (error) console.error(error);
  }

  function stopPartnerPresence() {
    window.clearInterval(partnerPresenceTimer);
    partnerPresenceTimer = 0;
    const previousId = partnerPresenceConversationId;
    partnerPresenceConversationId = "";
    if (previousId) void setPartnerPresence(previousId, false);
  }

  async function syncPartnerConversation({ markRead = true } = {}) {
    const conversationId = selectedPartnerConversationId();
    if (!isPartnerChatVisible() || !conversationId) {
      stopPartnerPresence();
      return;
    }

    if (partnerPresenceConversationId && partnerPresenceConversationId !== conversationId) {
      void setPartnerPresence(partnerPresenceConversationId, false);
    }
    partnerPresenceConversationId = conversationId;

    if (markRead) {
      const { error } = await client().rpc("mark_conversation_read", {
        target_conversation_id: conversationId,
      });
      if (error) console.error(error);
      else if (isPartnerChatVisible() && selectedPartnerConversationId() === conversationId) {
        const chat=mockData[currentOwnerType]?.chats.find(item=>item.conversationId===conversationId);
        chat?.messages.forEach(message=>{if(message.type==='in'&&!message.readAt)message.readAt=new Date().toISOString();});
        window.renderChatMessages?.();
      }
    } else {
      await setPartnerPresence(conversationId, true);
    }

    window.clearInterval(partnerPresenceTimer);
    partnerPresenceTimer = window.setInterval(() => {
      if (!isPartnerChatVisible() || selectedPartnerConversationId() !== partnerPresenceConversationId) {
        stopPartnerPresence();
        return;
      }
      void setPartnerPresence(partnerPresenceConversationId, true);
    }, 45_000);
  }

  window.motfSyncPartnerChatPresence = syncPartnerConversation;

  window.loadMotfPartnerChats = async function loadMotfPartnerChats(business = window.motfCurrentBusiness) {
    const version = ++partnerChatLoadVersion;
    if (!client() || !business || !window.motfHasBusinessPermission?.("chat")) return;
    const selectedConversationId = selectedPartnerConversationId();
    const { data: supportConversationId, error: supportStartError } = await client().rpc("start_support_conversation");
    if (supportStartError) console.warn("Could not prepare support conversation.", supportStartError);
    const relevant = await client().rpc('list_relevant_conversation_ids', {target_business_id: business.id, target_organization_id: null});
    if (version !== partnerChatLoadVersion || window.motfCurrentBusiness?.id !== business.id) return;
    if (relevant.error) { mockData[currentOwnerType].chats = []; window.renderChatList?.(); return console.error(relevant.error); }
    const relevantIds = (relevant.data || []).map(row => row.id);
    const businessQuery = relevantIds.length ? client().from("conversations")
      .select("id, organization_id, customer_name, group_name, last_message_at, history_started_at, conversation_contact_shares(contact_name,phone,last_shared_at), messages(id, sender_id, sender_name, sender_role, body, read_at, created_at)")
      .eq("business_id", business.id).in("id", relevantIds)
      .order("last_message_at", { ascending: false }) : Promise.resolve({data: [], error: null});
    const supportQuery = supportConversationId
      ? client().from("conversations").select("id, organization_id, customer_name, group_name, last_message_at, history_started_at, messages(id, sender_id, sender_name, sender_role, body, read_at, created_at)").eq("id", supportConversationId).limit(1)
      : Promise.resolve({ data: [], error: null });
    const [businessResult, supportResult] = await Promise.all([businessQuery, supportQuery]);
    if (version !== partnerChatLoadVersion) return;
    if (businessResult.error || supportResult.error) return console.error(businessResult.error || supportResult.error);
    const businessChats = (businessResult.data || []).map((conversation) => {
      const messages = mapMessages(conversation.messages, false, conversation.history_started_at);
      const userLabel = conversation.organization_id ? `단체 · ${conversation.group_name || "단체 문의"}` : conversation.group_name
        ? `${conversation.customer_name} (${conversation.group_name})`
        : conversation.customer_name;
      return {
        conversationId: conversation.id,
        user: userLabel,
        contactShares: (conversation.conversation_contact_shares || []).filter(row => !conversation.history_started_at || new Date(row.last_shared_at).getTime() >= new Date(conversation.history_started_at).getTime()),
        status: "대화 중",
        preview: messages.at(-1)?.text || "새 대화가 시작되었습니다.",
        messages,
      };
    });
    const supportChats = (supportResult.data || []).map((conversation) => {
      const messages = mapMessages(conversation.messages, true, conversation.history_started_at);
      return {
        conversationId: conversation.id,
        user: "모티프 운영팀",
        status: "항상 상단 고정",
        preview: messages.at(-1)?.text || "운영 관련 문의를 남겨주세요.",
        messages,
        isSupport: true,
      };
    });
    const chats = [...supportChats, ...businessChats];
    mockData[currentOwnerType].chats = chats;
    const selectedChat = chats.find((item) => item.conversationId === pendingChatLink)
      || chats.find((item) => item.conversationId === selectedConversationId) || chats[0];
    if (selectedChat?.conversationId === pendingChatLink) pendingChatLink = "";
    currentSelectedChatUser = selectedChat?.conversationId || selectedChat?.user || "";
    window.renderChatList?.();
    window.renderChatMessages?.();
    await syncPartnerConversation({ markRead: true });
  };

  window.sendChatMessage = async function sendDatabaseChatMessage() {
    if (window.motfPortalActive && !window.motfHasBusinessPermission?.("chat")) return;
    if (!window.motfCurrentBusiness) return originalSendChatMessage?.();
    const input = document.getElementById("chatMessageInput");
    const text = input?.value.trim();
    if (!text) return;
    const chat = mockData[currentOwnerType].chats.find((item) => (item.conversationId || item.user) === currentSelectedChatUser || item.user === currentSelectedChatUser);
    if (!chat?.conversationId) return alert("대화를 먼저 선택해주세요.");
    input.disabled = true;
    const { error } = await client().rpc("send_chat_message", {
      target_conversation_id: chat.conversationId,
      message_body: text,
    });
    input.disabled = false;
    if (error) {
      console.error(error);
      alert(`메시지를 보내지 못했습니다.\n${error.message}`);
      return;
    }
    input.value = "";
    await window.loadMotfPartnerChats();
    currentSelectedChatUser = chat.conversationId || chat.user;
    window.renderChatList?.();
    window.renderChatMessages?.();
  };

  window.motfOpenPartnerTransactionChat = async function (transactionId) {
    if (!window.motfHasBusinessPermission?.("chat")) return;
    if (!client() || !window.motfCurrentBusiness) return;
    const savedTransaction = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(transactionId));
    const { data, error } = await client().rpc(savedTransaction ? "start_partner_transaction_conversation" : "start_partner_pending_conversation", savedTransaction ? {
      target_kind: currentOwnerType === "market" ? "market" : "stay", target_transaction_id: transactionId,
    } : { target_order_id: String(transactionId) });
    if (error) return alert(error.message || "거래 채팅을 열지 못했습니다.");
    window.switchPanel?.("chat");
    pendingChatLink = data;
    await window.loadMotfPartnerChats();
    document.querySelector('.chat-layout')?.classList.add('is-room-open');
  };

  window.loadMotfAdminChats = async function loadMotfAdminChats() {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    const [businessResult, conversationResult] = await Promise.all([
      client().from("businesses").select("id, business_name, business_type, representative_name").order("business_name"),
      client().from("conversations")
        .select("id, business_id, organization_id, customer_name, group_name, last_message_at, history_started_at, messages(id, sender_id, sender_name, sender_role, body, read_at, created_at)").is("launch_archived_at",null)
        .order("last_message_at", { ascending: false }),
    ]);
    if (businessResult.error || conversationResult.error) return console.error(businessResult.error || conversationResult.error);
    adminChatBusinesses = businessResult.data || [];
    adminChatConversations = (conversationResult.data || []).map((conversation) => ({
      ...conversation,
      messages: mapMessages(conversation.messages, false, conversation.history_started_at),
    }));
    const linkedChat = adminChatConversations.find((chat) => chat.id === pendingChatLink);
    if (linkedChat) {
      masterSelectedChatPartner = linkedChat.business_id;
      masterSelectedChatUser = linkedChat.id;
      pendingChatLink = "";
    }
    if (!adminChatBusinesses.some((item) => item.id === masterSelectedChatPartner)) {
      masterSelectedChatPartner = adminChatBusinesses.find((item) => adminChatConversations.some((chat) => chat.business_id === item.id))?.id
        || adminChatBusinesses[0]?.id
        || "";
    }
    window.renderMasterChatMonitor();
  };

  window.renderMasterChatMonitor = function renderDatabaseMasterChatMonitor() {
    if (window.motfCurrentProfile?.role !== "admin") return;
    const partnerList = document.getElementById("masterChatPartnerList");
    const userList = document.getElementById("masterChatUserList");
    const messageArea = document.getElementById("masterChatMessageArea");
    const title = document.getElementById("masterChatPartnerTitle");
    const searchResult = document.getElementById("masterChatSearchResult");
    if (!partnerList || !userList || !messageArea || !title) return;

    const query = String(document.getElementById("masterChatSearch")?.value || "").trim().toLowerCase();
    const businessNames = new Map(adminChatBusinesses.map((business) => [business.id, String(business.business_name || "").toLowerCase()]));
    const visibleConversations = adminChatConversations.filter((conversation) => {
      if (!query) return true;
      const searchText = [
        businessNames.get(conversation.business_id),
        conversation.customer_name,
        conversation.group_name,
        ...conversation.messages.map((message) => message.text),
      ].join(" ").toLowerCase();
      return searchText.includes(query);
    });
    const visibleBusinesses = adminChatBusinesses.filter((business) => !query
      || businessNames.get(business.id)?.includes(query)
      || visibleConversations.some((conversation) => conversation.business_id === business.id));

    if (!visibleBusinesses.some((business) => business.id === masterSelectedChatPartner)) {
      masterSelectedChatPartner = visibleBusinesses[0]?.id || "";
      masterSelectedChatUser = "";
    }
    if (searchResult) searchResult.textContent = query
      ? `${visibleBusinesses.length}개 업장 · ${visibleConversations.length}개 대화`
      : `${adminChatConversations.length}개 대화`;

    partnerList.innerHTML = "";
    visibleBusinesses.forEach((business) => {
      const count = visibleConversations.filter((chat) => chat.business_id === business.id).length;
      const button = document.createElement("button");
      button.className = `master-list-item ${masterSelectedChatPartner === business.id ? "active" : ""}`;
      button.innerHTML = `<strong>${escapeHtml(business.business_name)}</strong><small>이용자 대화 ${count}건</small>`;
      button.onclick = () => {
        masterSelectedChatPartner = business.id;
        masterSelectedChatUser = "";
        window.renderMasterChatMonitor();
      };
      partnerList.appendChild(button);
    });
    if (!visibleBusinesses.length) partnerList.innerHTML = '<p class="master-chat-empty">검색 결과가 없습니다.</p>';

    const business = visibleBusinesses.find((item) => item.id === masterSelectedChatPartner);
    const conversations = visibleConversations.filter((chat) => chat.business_id === masterSelectedChatPartner);
    if (!conversations.some((chat) => chat.id === masterSelectedChatUser)) masterSelectedChatUser = conversations[0]?.id || "";
    title.innerText = business ? `${business.business_name} 사장님 채팅` : "파트너를 선택해 주세요";
    userList.innerHTML = "";
    conversations.forEach((conversation) => {
      const preview = conversation.messages.at(-1)?.text || "새 대화";
      const userLabel = conversation.organization_id ? `단체 · ${conversation.group_name || "단체 문의"}` : conversation.group_name ? `${conversation.customer_name} (${conversation.group_name})` : conversation.customer_name;
      const button = document.createElement("button");
      button.className = `master-list-item ${masterSelectedChatUser === conversation.id ? "active" : ""}`;
      button.innerHTML = `<strong>${escapeHtml(userLabel)}</strong><small>${escapeHtml(preview)}</small>`;
      button.onclick = () => {
        masterSelectedChatUser = conversation.id;
        window.renderMasterChatMonitor();
      };
      userList.appendChild(button);
    });
    if (!conversations.length) userList.innerHTML = '<p class="master-chat-empty">일치하는 대화가 없습니다.</p>';

    const conversation = conversations.find((chat) => chat.id === masterSelectedChatUser);
    if (!conversation) {
      messageArea.innerHTML = '<p style="color:var(--muted);">저장된 대화가 없습니다.</p>';
      return;
    }
    messageArea.innerHTML = conversation.messages.map((message) => {
      const incoming = business?.business_type === 'support' ? message.role !== 'admin' : message.role === "user";
      const sender = message.senderName || (incoming ? conversation.customer_name : message.role === "admin" ? "모티프 운영팀" : `${business?.business_name || "업장"} 사장님`);
      return `<div class="owner-chat-message ${incoming ? 'received' : 'sent'}"><div class="admin-chat-meta">${escapeHtml(sender)}</div><div class="chat-bubble ${incoming ? 'received' : 'sent'}">${escapeHtml(message.text)}</div><time datetime="${escapeHtml(message.createdAt || '')}">${escapeHtml(chatTimestamp(message.createdAt))}</time><small class="owner-chat-read-status">${chatReadLabel(message)}</small></div>`;
    }).join("");
    messageArea.scrollTop = messageArea.scrollHeight;
    if(business?.business_type === 'support')void markAdminSupportRead(conversation.id);
  };

  const adminReadRequests=new Set();
  async function markAdminSupportRead(conversationId){
    if(window.motfCurrentProfile?.role!=='admin' || document.visibilityState!=='visible' || !document.getElementById('panel-master-chat-monitor')?.classList.contains('active') || adminReadRequests.has(conversationId))return;
    const conversation=adminChatConversations.find(item=>item.id===conversationId);
    if(!conversation?.messages.some(message=>message.role!=='admin'&&!message.readAt))return;
    adminReadRequests.add(conversationId);
    try{
      const {error}=await client().rpc('mark_conversation_read',{target_conversation_id:conversationId});
      if(error){console.error(error);return;}
      conversation.messages.forEach(message=>{if(message.role!=='admin'&&!message.readAt)message.readAt=new Date().toISOString();});
      if(masterSelectedChatUser===conversationId&&window.motfCurrentProfile?.role==='admin')window.renderMasterChatMonitor();
    }catch(error){console.error(error);}finally{adminReadRequests.delete(conversationId);}
  }

  window.motfSendAdminChatMessage = async function sendAdminChatMessage(event) {
    event?.preventDefault?.();
    if (window.motfCurrentProfile?.role !== "admin" || !masterSelectedChatUser) return alert("답장할 대화를 먼저 선택해주세요.");
    const input = document.getElementById("masterChatMessageInput");
    const body = String(input?.value || "").trim();
    if (!body) return;
    input.disabled = true;
    const { error } = await client().rpc("send_chat_message", { target_conversation_id: masterSelectedChatUser, message_body: body });
    input.disabled = false;
    if (error) return alert(`메시지를 보내지 못했습니다.\n${error.message}`);
    input.value = "";
    await window.loadMotfAdminChats();
    input.focus();
  };

  window.loadMotfAdminSupportCases = async function loadMotfAdminSupportCases() {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    const { data, error } = await client().from("support_cases")
      .select("id, case_type, title, body, status, admin_note, created_at, contact_source, contact_details, reporter:profiles!support_cases_reporter_id_fkey(full_name, email), businesses(business_name)")
      .order("created_at", { ascending: false });
    if (error) {
      const status = document.getElementById('adminContactStatus');
      if (status) status.textContent = '문의 목록을 불러오지 못했습니다. SQL 102 적용 여부와 연결을 확인해주세요.';
      return console.error(error);
    }
    const typeText = { inquiry: "문의", dispute: "분쟁" };
    const statusText = { received: "접수", processing: "처리 중", resolved: "완료" };
    masterExtendedData.cases = (data || []).map((item) => ({
      id: item.id,
      type: ({partner:'입점 문의',feedback:'건의사항'})[item.contact_source] || typeText[item.case_type] || item.case_type,
      reporter: escapeHtml(item.contact_details?.contactName || item.reporter?.full_name || item.reporter?.email || (item.contact_source ? "비회원 접수" : "이용자")),
      partner: escapeHtml(item.businesses?.business_name || "플랫폼 문의"),
      title: escapeHtml(item.title),
      detail: escapeHtml(item.body),
      date: new Date(item.created_at).toLocaleDateString("ko-KR"),
      status: statusText[item.status] || item.status,
      contact: item.contact_details || {},
      note: item.admin_note || '',
      createdAt: item.created_at,
    }));
    window.renderMasterCases();
  };

  window.renderMasterCases = function renderDatabaseMasterCases() {
    if (window.motfCurrentProfile?.role !== "admin") return originalRenderMasterCases?.();
    return originalRenderMasterCases?.();
  };

  window.updateMasterCaseStatus = async function updateDatabaseMasterCaseStatus(id, statusLabel) {
    if (window.motfCurrentProfile?.role !== "admin") return;
    const statusMap = { "접수": "received", "처리 중": "processing", "완료": "resolved" };
    const { error } = await client().rpc("review_support_case", {
      target_case_id: id,
      new_status: statusMap[statusLabel] || statusLabel,
      note: null,
    });
    if (error) {
      console.error(error);
      alert(`문의 상태를 변경하지 못했습니다.\n${error.message}`);
      return;
    }
    await window.loadMotfAdminSupportCases();
  };

  window.loadMotfAdminModeration = async function loadMotfAdminModeration() {
    if (!client() || window.motfCurrentProfile?.role !== "admin") return;
    const [reviews, posts] = await Promise.all([
      client().from("reviews").select("id, author_name, rating, body, is_hidden, report_count, created_at, businesses(business_name)").order("created_at", { ascending:false }).limit(500),
      client().from("community_posts").select("id, author_name, title, body, is_hidden, report_count, created_at").order("created_at", { ascending:false }).limit(500),
    ]);
    if (reviews.error || posts.error) return console.error(reviews.error || posts.error);
    masterExtendedData.reviews = (reviews.data || []).map((item) => ({
      id:item.id, partner:escapeHtml(item.businesses?.business_name || "숙소"), rating:Math.max(1,Math.min(5,Math.round(Number(item.rating || 0) / (Number(item.rating || 0) > 5 ? 2 : 1)))),
      text:escapeHtml(item.body), author:escapeHtml(item.author_name || "이용자"), date:new Date(item.created_at).toLocaleDateString("ko-KR"), hidden:item.is_hidden, reports:item.report_count || 0,
    }));
    masterExtendedData.community = (posts.data || []).map((item) => ({
      id:item.id, title:escapeHtml(item.title), text:escapeHtml(item.body), author:escapeHtml(item.author_name || "익명"), date:new Date(item.created_at).toLocaleDateString("ko-KR"), hidden:item.is_hidden, reports:item.report_count || 0,
    }));
    window.renderMasterContent?.();
  };

  window.toggleMasterContent = async function toggleDatabaseMasterContent(id) {
    if (window.motfCurrentProfile?.role !== "admin") return;
    const table = masterContentTab === "reviews" ? "reviews" : "community_posts";
    const item = masterExtendedData[masterContentTab].find((row) => row.id === id);
    if (!item) return;
    const { error } = await client().from(table).update({ is_hidden:!item.hidden }).eq("id", id);
    if (error) return alert(error.message || "노출 상태를 변경하지 못했습니다.");
    await window.loadMotfAdminModeration();
  };

  function scheduleChatReload() {
    window.clearTimeout(chatReloadTimer);
    chatReloadTimer = window.setTimeout(() => {
      if (window.motfCurrentProfile?.role === "admin") window.loadMotfAdminChats();
      else if (window.motfCurrentBusiness) window.loadMotfPartnerChats();
    }, 250);
  }

  window.addEventListener("motf:owner-panel-change", () => {
    if (isPartnerChatVisible()) void syncPartnerConversation({ markRead: true });
    else stopPartnerPresence();
  });
  window.addEventListener("motf:owner-chat-change", () => {
    void syncPartnerConversation({ markRead: true });
  });
  document.addEventListener("visibilitychange", () => {
    if(window.motfCurrentProfile?.role==='admin'&&document.visibilityState==='visible')window.renderMasterChatMonitor?.();
    if (isPartnerChatVisible()) void syncPartnerConversation({ markRead: true });
    else stopPartnerPresence();
  });
  window.addEventListener("pagehide", stopPartnerPresence);
  window.addEventListener("motf:owner-workspace-clear", () => {
    partnerTransactions = [];
    partnerChatLoadVersion += 1;
    stopPartnerPresence();
    ['stay', 'market'].forEach((type) => {
      if (mockData[type]) { mockData[type].orders = []; mockData[type].chats = []; }
    });
  });

  function formatPhoneInput(value = "") {
    const digits = String(value || "").replace(/\D/g, "").slice(0, 11);
    if (digits.startsWith("02")) {
      if (digits.length <= 2) return digits;
      if (digits.length <= 6) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
      return `${digits.slice(0, 2)}-${digits.slice(2, digits.length - 4)}-${digits.slice(-4)}`;
    }
    if (digits.length <= 3) return digits;
    if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }

  document.addEventListener("input", (event) => {
    if (event.target.id === "masterChatSearch") {
      window.renderMasterChatMonitor?.();
    }
    if (event.target.matches('input[type="tel"], #motfBusinessPhone, #motfOwnerPhone, [data-phone-input]')) {
      event.target.value = formatPhoneInput(event.target.value);
    }
    if (event.target.matches("[data-money-input], [data-extra-money]")) {
      const amount = Number(String(event.target.value || "").replace(/\D/g, "")) || 0;
      event.target.value = amount ? amount.toLocaleString("ko-KR") : "";
      if (event.target.matches("[data-extra-money]")) window.motfUpdateExtraChargeTotal?.();
    }
  });

  window.setTimeout(() => {
    if (!client()) return;
    client().channel("owner-chat-updates")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, scheduleChatReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, scheduleChatReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "support_cases" }, () => window.loadMotfAdminSupportCases?.())
      .on("postgres_changes", { event: "*", schema: "public", table: "reviews" }, () => window.loadMotfAdminModeration?.())
      .on("postgres_changes", { event: "*", schema: "public", table: "community_posts" }, () => window.loadMotfAdminModeration?.())
      .subscribe();
  }, 0);
})();
