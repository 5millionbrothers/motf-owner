(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let rows=[],bound=false;
  const reviewLabels={pending:'검토 대기',approved:'공개',rejected:'비공개·수정 필요',legacy:'기존 모집 기록'};
  const benefitLabels={requested:'혜택 검토 중',issued:'쿠폰 발급',declined:'혜택 미발급'};
  const scopeLabels={stay:'숙소',market:'대성공판장'};
  function html(){return `
    <section data-admin-content-pane="records" hidden><div class="admin-control-card"><h2>공개 MT 기록 심사</h2><p>이용자가 완료한 MT에서 동의한 기록만 게시됩니다. 운영자가 숨겨도 이용자의 동의 상태는 변경하지 않습니다.</p></div><div id="adminMtRecordList" class="admin-control-list"></div></section>
    <section data-admin-content-pane="gatherings" hidden><div class="admin-control-card"><h2>같이 가요 심사</h2>
      <p>일정·비용·취소 안내와 오픈채팅 링크를 확인한 뒤 승인하세요. 모임 혜택은 모임이 확정된 모집자에게만 발급합니다.</p>
      <button type="button" class="secondary-btn" data-admin-gatherings-refresh>새로고침</button><p role="status" id="adminGatheringStatus"></p></div>
      <div id="adminGatheringList" class="admin-control-list"></div></section>`;}
  function gatheringRow(row) {
    const reports=Array.isArray(row.report_reasons)?row.report_reasons:[];
    const reviewable=['pending','approved','legacy'].includes(row.review_state);
    const pending=row.review_state==='pending';
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
    const facts=[['일정', [row.start,row.time,row.end!==row.start?'~ '+row.end:''].filter(Boolean).join(' ')],
      ['만남 장소',[row.region,row.place].filter(Boolean).join(' · ')],['모집',row.seats],
      ['1인 예상 비용',Number(row.budget||0).toLocaleString('ko-KR')+'원'],['비용 포함 항목',row.cost],['취소 안내',row.cancellation]];
    return `<details class="admin-control-card admin-gathering-item" data-admin-gathering-item="${esc(row.id)}" ${pending||row.benefit_state==='requested'||reports.length?'open':''}>
      <summary><strong>${esc(row.title)}</strong><span>${esc(row.alias)} · ${esc(reviewLabels[row.review_state])} · ${row.status==='closed'?'모집 마감':'모집 중'}${benefitLabels[row.benefit_state]?' · '+benefitLabels[row.benefit_state]:''}${reports.length?' · 신고 접수':''}</span></summary>
      <dl class="admin-gathering-facts">${facts.map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value||'미등록')}</dd></div>`).join('')}</dl>
      <p class="admin-gathering-body">${esc(row.body)}</p>
      ${/^https:\/\/open[.]kakao[.]com\/o\/[A-Za-z0-9]{2,80}$/.test(row.chat||'')?`<a class="secondary-btn" href="${esc(row.chat)}" target="_blank" rel="noopener noreferrer">오픈채팅 링크 열기</a>`:''}
      ${['approved','legacy'].includes(row.review_state)?`<a class="secondary-btn" href="https://motf.co.kr/community?section=together&amp;gathering=${encodeURIComponent(row.id)}" target="_blank" rel="noopener noreferrer">이용자 화면</a>`:''}
      ${reports.length?`<section><h3>최근 신고 사유</h3><ul>${reports.map(reason=>`<li>${esc(reason)}</li>`).join('')}</ul></section>`:''}
      ${row.review_message?`<p>검토 안내 · ${esc(row.review_message)}</p>`:''}
      ${reviewable?`<form class="admin-gathering-form" data-admin-gathering-action="review">
        <label>${pending?'반려':'비공개'} 사유<textarea name="note" maxlength="300" rows="2"></textarea></label>
        <div class="motf-admin-action-group">${pending?`<button class="primary-btn" type="submit" value="approve" ${row.end<today?'disabled':''}>게시 승인</button>`:''}
          <button class="secondary-btn" type="submit" value="decline">${pending?'수정 요청':'비공개 처리'}</button></div></form>`:''}
      ${row.benefit_message?`<p>혜택 안내 · ${esc(row.benefit_message)}</p>`:''}
      ${row.benefit_state==='requested'?`<form class="admin-gathering-form" data-admin-gathering-action="benefit">
        <h3>${esc(scopeLabels[row.benefit_scope])} 쿠폰 신청</h3>
        <div class="admin-form-grid"><label>할인 금액 (원)<input name="amount" type="number" min="1" max="1000000" required></label>
          <label>유효기간 마지막 날<input name="validUntil" type="date" min="${today}" max="${esc(row.end)}" required></label></div>
        <label>미발급 사유<textarea name="note" maxlength="300" rows="2"></textarea></label>
        <div class="motf-admin-action-group"><button class="primary-btn" type="submit" value="approve" ${row.end<today?'disabled':''}>쿠폰 발급</button><button class="secondary-btn" type="submit" value="decline" formnovalidate>미발급 처리</button></div></form>`:''}
      </details>`;
  }
  async function loadGatherings(message='') {
    const host=document.querySelector('#adminGatheringList'), status=document.querySelector('#adminGatheringStatus');
    if(!host||window.motfCurrentProfile?.role!=='admin')return;
    status.textContent='불러오는 중…';
    try {
      const {data,error}=await motfSupabase.rpc('admin_list_mt_gatherings');
      if(error)throw error;
      host.innerHTML=(data||[]).map(gatheringRow).join('')||'<p class="admin-control-empty">모집글이 없습니다.</p>';
      status.textContent=message;
    }catch(error){status.textContent='목록을 불러오지 못했습니다. DB 123번 적용과 운영자 권한을 확인해주세요.';console.warn(error);}
  }
  async function load(){const host=document.querySelector('#adminMtRecordList');if(!host||window.motfCurrentProfile?.role!=='admin')return;const{data,error}=await motfSupabase.from('mt_record_shares').select('id,title,alias,is_public,moderation_hidden,consented_at').order('consented_at',{ascending:false}).limit(200);if(error){host.textContent='공개 기록을 불러오지 못했습니다. DB 86번 적용과 운영자 권한을 확인해주세요.';return;}rows=data||[];host.innerHTML=rows.map(row=>`<article class="admin-control-row"><div><strong>${esc(row.title)}</strong><span>${esc(row.alias)} · ${row.is_public?'공개 동의':'동의 철회'} · ${row.moderation_hidden?'운영자 숨김':'노출 허용'}</span></div><div class="motf-admin-action-group"><a class="secondary-btn" href="https://motf.co.kr/community?section=records&record=${encodeURIComponent(row.id)}" target="_blank" rel="noopener noreferrer">공개 내용</a><button class="secondary-btn" data-admin-record-toggle="${esc(row.id)}">${row.moderation_hidden?'숨김 해제':'숨기기'}</button></div></article>`).join('')||'<div class="admin-control-empty">공개에 동의한 MT 기록이 없습니다.</div>';}
  function bind() {
    if(bound)return;
    bound=true;
    document.querySelector('.admin-content-tabs').insertAdjacentHTML('beforeend','<button data-admin-content-tab="records">공개 MT 기록</button><button data-admin-content-tab="gatherings">같이 가요 심사</button>');
    document.addEventListener('click',async event=>{
      if(event.target.closest('[data-admin-content-tab="gatherings"],[data-admin-gatherings-refresh]'))return loadGatherings();
      const button=event.target.closest('[data-admin-record-toggle]');
      if(!button)return;
      if(window.motfCurrentProfile?.role!=='admin')return alert('운영자 권한이 필요합니다.');
      const row=rows.find(row=>row.id===button.dataset.adminRecordToggle);
      if(!row)return;
      button.disabled=true;
      try{const{error}=await motfSupabase.rpc('moderate_mt_record',{target_record_id:row.id,hide_record:!row.moderation_hidden});if(error)throw error;await load();}
      catch(error){alert(error.message);}finally{button.disabled=false;}
    });
    document.addEventListener('submit',async event=>{
      const form=event.target.closest('[data-admin-gathering-action]');
      if(!form)return;
      event.preventDefault();
      if(window.motfCurrentProfile?.role!=='admin'||!event.submitter||form.dataset.busy)return;
      const benefit=form.dataset.adminGatheringAction==='benefit', approve=event.submitter.value==='approve';
      const data=new FormData(form), note=String(data.get('note')||'').trim();
      const status=document.querySelector('#adminGatheringStatus');
      if(!approve&&!note){status.textContent='처리 사유를 적어주세요.';form.elements.note.focus();return;}
      const payload={target_post_id:form.closest('[data-admin-gathering-item]').dataset.adminGatheringItem,approve,note:approve?null:note};
      if(benefit&&approve){payload.amount=Number(data.get('amount'));payload.valid_until=data.get('validUntil');}
      const buttons=[...form.querySelectorAll('button:not(:disabled)')];
      form.dataset.busy='true';
      buttons.forEach(button=>button.disabled=true);
      try {
        const {error}=await motfSupabase.rpc(benefit?'admin_resolve_mt_gathering_benefit':'admin_review_mt_gathering',payload);
        if(error)throw error;
        await loadGatherings(benefit&&approve?'쿠폰을 발급했습니다.':'처리했습니다.');
      }catch(error){status.textContent=error.message||'처리하지 못했습니다.';}
      finally{delete form.dataset.busy;buttons.forEach(button=>button.disabled=false);}
    });
  }
  window.motfAdminCommunityRecords={html,load,bind};
})();
