const h=["봉화읍 내성로","봉화군 삼계리","봉화초등학교"];class p{constructor(e){this.searchBtn=e.searchBtn,this.postcodeInput=e.postcodeInput,this.roadInput=e.roadInput,this.detailInput=e.detailInput,this.hiddenInput=e.hiddenInput,this.modal=e.modal,this.closeBtn=e.closeBtn,this.container=e.container,this._page=1,this._pageSize=10,this._lastKeyword="",this._total=0,this._items=[],this._reqSeq=0,this._uiReady=!1,this.init()}init(){if(this.closeBtn&&this.closeBtn.addEventListener("click",()=>this.closeModal()),this.modal){const e=this.modal.querySelector(".modal-overlay");e&&e.addEventListener("click",()=>this.closeModal())}if(this.searchBtn&&this.searchBtn.addEventListener("click",()=>this.openSearch()),!this._delegateBound){this._delegateBound=!0;const e=this.searchBtn,s=e&&e.id||"searchAddressBtn";document.addEventListener("click",i=>{i.target&&i.target.closest&&i.target.closest("#"+s)&&(this.modal&&!this.modal.classList.contains("hidden")||this.openSearch())})}this.detailInput&&this.detailInput.addEventListener("input",()=>this.updateFullAddress())}openSearch(){var e;if(!this.container){alert("주소 검색 컨테이너가 존재하지 않습니다.");return}if(!window.JusoService||!((e=window.electronAPI)!=null&&e.jusoSearch)){alert("juso 주소 검색은 데스크톱(Electron) 환경에서만 사용 가능합니다.");return}this.modal&&this.modal.classList.remove("hidden"),this._renderSearchUI(),setTimeout(()=>{const s=this.container.querySelector(".juso-search-input");s&&s.focus()},50)}_renderSearchUI(){if(this._uiReady&&this.container.querySelector(".juso-search-input"))return;const e="juso-"+Math.random().toString(36).slice(2,8);this.container.innerHTML=`
            <div class="juso-search-wrap" data-id="${e}">
                <div class="juso-search-row">
                    <input type="text" class="juso-search-input"
                        placeholder="도로명/지번/건물명 검색"
                        autocomplete="off" maxlength="80">
                    <button type="button" class="juso-search-btn">검색</button>
                </div>
                <div class="juso-search-hint">예: ${h.map(t=>`<button type="button" class="juso-example" data-q="${t}">${t}</button>`).join(", ")}</div>
                <div class="juso-search-status" aria-live="polite"></div>
                <ul class="juso-search-results"></ul>
                <div class="juso-search-pager">
                    <button type="button" class="juso-page-prev" disabled>← 이전</button>
                    <span class="juso-page-info">0 건</span>
                    <button type="button" class="juso-page-next" disabled>다음 →</button>
                </div>
            </div>
        `;const s=this.container.querySelector(".juso-search-input"),i=this.container.querySelector(".juso-search-btn"),r=this.container.querySelector(".juso-search-results"),a=this.container.querySelector(".juso-page-prev"),n=this.container.querySelector(".juso-page-next"),d=(t=1)=>{const o=(s.value||"").trim();o&&(this._lastKeyword=o,this._page=t,this._runSearch())};i.addEventListener("click",()=>d(1)),this.container.querySelector(".juso-search-hint").addEventListener("click",t=>{const o=t.target.closest(".juso-example");o&&(s.value=o.dataset.q,d(1))}),s.addEventListener("keydown",t=>{t.key==="Enter"&&(t.preventDefault(),d(1))}),a.addEventListener("click",()=>{this._page>1&&d(this._page-1)}),n.addEventListener("click",()=>{const t=Math.max(1,Math.ceil(this._total/this._pageSize));this._page<t&&d(this._page+1)}),r.addEventListener("click",t=>{const o=t.target.closest("li[data-idx]");if(!o)return;const u=Number(o.dataset.idx),c=this._items[u];c&&this._onJusoSelected(c)}),r.addEventListener("keydown",t=>{if(t.key!=="Enter")return;const o=document.activeElement;if(o&&o.dataset&&o.dataset.idx!==void 0){t.preventDefault();const u=Number(o.dataset.idx),c=this._items[u];c&&this._onJusoSelected(c)}}),this._uiReady=!0}async _runSearch(){const e=this.container.querySelector(".juso-search-status"),s=this.container.querySelector(".juso-search-results"),i=this.container.querySelector(".juso-page-prev"),r=this.container.querySelector(".juso-page-next"),a=this.container.querySelector(".juso-page-info"),n=++this._reqSeq,d=()=>n!==this._reqSeq;e.textContent="검색 중...",s.innerHTML="",i.disabled=!0,r.disabled=!0;try{const t=await window.JusoService.search(this._lastKeyword,{page:this._page,size:this._pageSize});if(d())return;if(!t.ok){e.textContent=`오류: ${t.error||"검색 실패"}`,a.textContent="0 건",this._items=[],this._total=0;return}if(this._items=t.items||[],this._total=Number(t.total)||0,this._items.length===0){e.textContent="검색 결과가 없습니다.",a.textContent="0 건";return}e.textContent="",this._renderResults(s);const o=Math.max(1,Math.ceil(this._total/this._pageSize));a.textContent=`${this._total.toLocaleString()} 건 (${this._page}/${o})`,i.disabled=this._page<=1,r.disabled=this._page>=o}catch(t){if(d())return;e.textContent=`오류: ${(t==null?void 0:t.message)||"알 수 없는 오류"}`}}_renderResults(e){var r;const s=((r=window.sanitize)==null?void 0:r.escapeHTML)||(a=>String(a??"").replace(/[&<>"']/g,n=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[n])),i=this._items.map((a,n)=>{const d=s(a.roadAddr||a.roadAddrPart1||""),t=s(a.jibunAddr||""),o=s(a.zipNo||""),u=s(a.bdNm||"");return`
                <li data-idx="${n}" tabindex="0">
                    <div class="juso-item-road">
                        <span class="juso-zip">[${o}]</span>
                        <strong>${d}</strong>
                        ${u?`<span class="juso-bdnm">(${u})</span>`:""}
                    </div>
                    <div class="juso-item-jibun">지번: ${t}</div>
                </li>
            `}).join("");e.innerHTML=i}_onJusoSelected(e){const s=String(e.bdKdcd||"")==="1",i={zonecode:e.zipNo||"",roadAddress:e.roadAddr||e.roadAddrPart1||"",jibunAddress:e.jibunAddr||"",bname:e.liNm||e.emdNm||"",buildingName:e.bdNm||"",apartment:s?"Y":"N",sido:e.siNm||"",sigungu:e.sggNm||""};this.onAddressSelected(i)}onAddressSelected(e){const s=e.roadAddress||"";let i="";e.bname&&/[동로가]$/.test(e.bname)&&(i+=e.bname),e.buildingName&&e.apartment==="Y"&&(i+=i!==""?", "+e.buildingName:e.buildingName),i!==""&&(i=" ("+i+")"),this.postcodeInput&&(this.postcodeInput.value=e.zonecode||""),this.roadInput&&(this.roadInput.value=s+i),this.detailInput&&this.detailInput.focus(),this.updateFullAddress(),this.closeModal()}closeModal(){this._reqSeq++,this.modal&&this.modal.classList.add("hidden"),setTimeout(()=>{this.container&&(this.container.innerHTML=""),this._uiReady=!1,this._items=[],this._page=1,this._total=0,this._lastKeyword=""},100)}updateFullAddress(){var r,a,n;if(!this.hiddenInput)return;const e=((r=this.postcodeInput)==null?void 0:r.value)||"",s=((a=this.roadInput)==null?void 0:a.value)||"",i=((n=this.detailInput)==null?void 0:n.value)||"";e&&s?this.hiddenInput.value=`(${e}) ${s}${i?" "+i:""}`:this.hiddenInput.value=""}clear(){this.postcodeInput&&(this.postcodeInput.value=""),this.roadInput&&(this.roadInput.value=""),this.detailInput&&(this.detailInput.value=""),this.hiddenInput&&(this.hiddenInput.value="")}setValue(e,s,i){this.postcodeInput&&(this.postcodeInput.value=e||""),this.roadInput&&(this.roadInput.value=s||""),this.detailInput&&(this.detailInput.value=i||""),this.updateFullAddress()}}(function(){if(typeof document>"u"||document.getElementById("juso-search-style"))return;const e=document.createElement("style");e.id="juso-search-style",e.textContent=`
        .juso-search-wrap { display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
        .juso-search-row { display: flex; gap: 6px; }
        .juso-search-input { flex: 1; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 6px; font-size: 14px; outline: none; }
        .juso-search-input:focus { border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,0.2); }
        .juso-search-btn { padding: 8px 14px; background: #2563eb; color: #fff; border: 0; border-radius: 6px; cursor: pointer; font-weight: 500; }
        .juso-search-btn:hover { background: #1d4ed8; }
        .juso-search-hint { font-size: 12px; color: #6b7280; }
        .juso-example { padding: 0; margin: 0; background: none; border: 0; font: inherit; color: #2563eb; cursor: pointer; text-decoration: underline; }
        .juso-example:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; border-radius: 2px; }
        [data-theme="dark"] .juso-example { color: #60a5fa; }
        .juso-search-status { min-height: 18px; font-size: 12px; color: #6b7280; }
        .juso-search-results { list-style: none; padding: 0; margin: 0; max-height: 360px; overflow-y: auto; border: 1px solid #e5e7eb; border-radius: 6px; }
        .juso-search-results:empty { border: 0; }
        .juso-search-results li { padding: 10px 12px; border-bottom: 1px solid #f3f4f6; cursor: pointer; outline: none; }
        .juso-search-results li:last-child { border-bottom: 0; }
        .juso-search-results li:hover, .juso-search-results li:focus { background: #eff6ff; }
        .juso-item-road { font-size: 14px; color: #111827; }
        .juso-item-road strong { font-weight: 600; }
        .juso-zip { display: inline-block; min-width: 50px; color: #2563eb; font-size: 12px; margin-right: 4px; }
        .juso-bdnm { color: #6b7280; font-size: 12px; margin-left: 4px; }
        .juso-item-jibun { font-size: 12px; color: #6b7280; margin-top: 2px; }
        .juso-search-pager { display: flex; justify-content: space-between; align-items: center; padding-top: 4px; font-size: 13px; }
        .juso-search-pager button { padding: 4px 10px; background: #f3f4f6; border: 1px solid #d1d5db; border-radius: 4px; cursor: pointer; }
        .juso-search-pager button:disabled { opacity: 0.4; cursor: not-allowed; }
        .juso-page-info { color: #6b7280; }
        /* 다크 모드 */
        [data-theme="dark"] .juso-search-input { background: #1f2937; color: #f9fafb; border-color: #374151; }
        [data-theme="dark"] .juso-search-input:focus { border-color: #60a5fa; }
        [data-theme="dark"] .juso-search-hint, [data-theme="dark"] .juso-search-status, [data-theme="dark"] .juso-page-info, [data-theme="dark"] .juso-item-jibun, [data-theme="dark"] .juso-bdnm { color: #9ca3af; }
        [data-theme="dark"] .juso-search-results { border-color: #374151; }
        [data-theme="dark"] .juso-search-results li { border-color: #1f2937; color: #e5e7eb; }
        [data-theme="dark"] .juso-search-results li:hover, [data-theme="dark"] .juso-search-results li:focus { background: #1e3a8a; }
        [data-theme="dark"] .juso-item-road { color: #f9fafb; }
        [data-theme="dark"] .juso-search-pager button { background: #1f2937; border-color: #374151; color: #e5e7eb; }
        [data-theme="dark"] .juso-zip { color: #60a5fa; }
    `,document.head.appendChild(e)})();window.AddressManager=p;
