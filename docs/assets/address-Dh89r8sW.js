const h=["봉화읍 내성로","봉화군 삼계리","봉화초등학교"];class p{constructor(e){this.searchBtn=e.searchBtn,this.postcodeInput=e.postcodeInput,this.roadInput=e.roadInput,this.detailInput=e.detailInput,this.hiddenInput=e.hiddenInput,this.modal=e.modal,this.closeBtn=e.closeBtn,this.container=e.container,this._page=1,this._pageSize=10,this._lastKeyword="",this._total=0,this._items=[],this._reqSeq=0,this._inflight=null,this._resetTimer=null,this._uiReady=!1,this.init()}init(){if(this.closeBtn&&this.closeBtn.addEventListener("click",()=>this.closeModal()),this.modal){const e=this.modal.querySelector(".modal-overlay");e&&e.addEventListener("click",()=>this.closeModal())}if(this.searchBtn&&this.searchBtn.addEventListener("click",()=>this.openSearch()),!this._delegateBound){this._delegateBound=!0;const e=this.searchBtn,t=e&&e.id||"searchAddressBtn";document.addEventListener("click",s=>{s.target&&s.target.closest&&s.target.closest("#"+t)&&(this.modal&&!this.modal.classList.contains("hidden")||this.openSearch())})}this.detailInput&&this.detailInput.addEventListener("input",()=>this.updateFullAddress())}openSearch(){var e;if(!this.container){alert("주소 검색 컨테이너가 존재하지 않습니다.");return}if(!window.JusoService||!((e=window.electronAPI)!=null&&e.jusoSearch)){alert("juso 주소 검색은 데스크톱(Electron) 환경에서만 사용 가능합니다.");return}this._resetTimer&&this._resetNow(),this.modal&&this.modal.classList.remove("hidden"),this._renderSearchUI(),setTimeout(()=>{const t=this.container.querySelector(".juso-search-input");t&&t.focus()},50)}_renderSearchUI(){if(this._uiReady&&this.container.querySelector(".juso-search-input"))return;const e="juso-"+Math.random().toString(36).slice(2,8);this.container.innerHTML=`
            <div class="juso-search-wrap" data-id="${e}">
                <div class="juso-search-row">
                    <input type="text" class="juso-search-input"
                        placeholder="도로명/지번/건물명 검색"
                        autocomplete="off" maxlength="80">
                    <button type="button" class="juso-search-btn">검색</button>
                </div>
                <div class="juso-search-hint">예: ${h.map(o=>`<button type="button" class="juso-example" data-q="${o}">${o}</button>`).join(", ")}</div>
                <div class="juso-search-status" aria-live="polite"></div>
                <ul class="juso-search-results"></ul>
                <div class="juso-search-pager">
                    <button type="button" class="juso-page-prev" disabled>← 이전</button>
                    <span class="juso-page-info">0 건</span>
                    <button type="button" class="juso-page-next" disabled>다음 →</button>
                </div>
            </div>
        `;const t=this.container.querySelector(".juso-search-input"),s=this.container.querySelector(".juso-search-btn"),a=this.container.querySelector(".juso-search-results"),r=this.container.querySelector(".juso-page-prev"),n=this.container.querySelector(".juso-page-next"),d=(o=1)=>{const i=(t.value||"").trim();i&&(this._lastKeyword=i,this._page=o,this._runSearch())};s.addEventListener("click",()=>d(1)),this.container.querySelector(".juso-search-hint").addEventListener("click",o=>{const i=o.target.closest(".juso-example");i&&(t.value=i.dataset.q,d(1))}),t.addEventListener("keydown",o=>{o.key==="Enter"&&(o.preventDefault(),d(1))}),r.addEventListener("click",()=>{this._page>1&&d(this._page-1)}),n.addEventListener("click",()=>{const o=Math.max(1,Math.ceil(this._total/this._pageSize));this._page<o&&d(this._page+1)}),a.addEventListener("click",o=>{const i=o.target.closest("li[data-idx]");if(!i)return;const u=Number(i.dataset.idx),c=this._items[u];c&&this._onJusoSelected(c)}),a.addEventListener("keydown",o=>{if(o.key!=="Enter")return;const i=document.activeElement;if(i&&i.dataset&&i.dataset.idx!==void 0){o.preventDefault();const u=Number(i.dataset.idx),c=this._items[u];c&&this._onJusoSelected(c)}}),this._uiReady=!0}async _runSearch(){const e=`${this._page}|${this._lastKeyword}`;if(this._inflight===e)return;const t=this.container.querySelector(".juso-search-status"),s=this.container.querySelector(".juso-search-results"),a=this.container.querySelector(".juso-page-prev"),r=this.container.querySelector(".juso-page-next"),n=this.container.querySelector(".juso-page-info"),d=++this._reqSeq,o=()=>d!==this._reqSeq;this._inflight=e,t.textContent="검색 중...",s.innerHTML="",a.disabled=!0,r.disabled=!0;try{const i=await window.JusoService.search(this._lastKeyword,{page:this._page,size:this._pageSize});if(o())return;if(!i.ok){t.textContent=`오류: ${i.error||"검색 실패"}`,n.textContent="0 건",this._items=[],this._total=0;return}if(this._items=i.items||[],this._total=Number(i.total)||0,this._items.length===0){t.textContent="검색 결과가 없습니다.",n.textContent="0 건";return}t.textContent="",this._renderResults(s);const u=Math.max(1,Math.ceil(this._total/this._pageSize));n.textContent=`${this._total.toLocaleString()} 건 (${this._page}/${u})`,a.disabled=this._page<=1,r.disabled=this._page>=u}catch(i){if(o())return;t.textContent=`오류: ${(i==null?void 0:i.message)||"알 수 없는 오류"}`}finally{o()||(this._inflight=null)}}_renderResults(e){var a;const t=((a=window.sanitize)==null?void 0:a.escapeHTML)||(r=>String(r??"").replace(/[&<>"']/g,n=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[n])),s=this._items.map((r,n)=>{const d=t(r.roadAddr||r.roadAddrPart1||""),o=t(r.jibunAddr||""),i=t(r.zipNo||""),u=t(r.bdNm||"");return`
                <li data-idx="${n}" tabindex="0">
                    <div class="juso-item-road">
                        <span class="juso-zip">[${i}]</span>
                        <strong>${d}</strong>
                        ${u?`<span class="juso-bdnm">(${u})</span>`:""}
                    </div>
                    <div class="juso-item-jibun">지번: ${o}</div>
                </li>
            `}).join("");e.innerHTML=s}_onJusoSelected(e){const t=String(e.bdKdcd||"")==="1",s={zonecode:e.zipNo||"",roadAddress:e.roadAddr||e.roadAddrPart1||"",jibunAddress:e.jibunAddr||"",bname:e.liNm||e.emdNm||"",buildingName:e.bdNm||"",apartment:t?"Y":"N",sido:e.siNm||"",sigungu:e.sggNm||""};this.onAddressSelected(s)}onAddressSelected(e){const t=e.roadAddress||"";let s="";e.bname&&/[동로가]$/.test(e.bname)&&(s+=e.bname),e.buildingName&&e.apartment==="Y"&&(s+=s!==""?", "+e.buildingName:e.buildingName),s!==""&&(s=" ("+s+")"),this.postcodeInput&&(this.postcodeInput.value=e.zonecode||""),this.roadInput&&(this.roadInput.value=t+s),this.detailInput&&this.detailInput.focus(),this.updateFullAddress(),this.closeModal()}closeModal(){this._reqSeq++,this._inflight=null,this.modal&&this.modal.classList.add("hidden"),this._resetTimer&&clearTimeout(this._resetTimer),this._resetTimer=setTimeout(()=>this._resetNow(),100)}_resetNow(){clearTimeout(this._resetTimer),this._resetTimer=null,this.container&&(this.container.innerHTML=""),this._uiReady=!1,this._items=[],this._page=1,this._total=0,this._lastKeyword=""}updateFullAddress(){var a,r,n;if(!this.hiddenInput)return;const e=((a=this.postcodeInput)==null?void 0:a.value)||"",t=((r=this.roadInput)==null?void 0:r.value)||"",s=((n=this.detailInput)==null?void 0:n.value)||"";e&&t?this.hiddenInput.value=`(${e}) ${t}${s?" "+s:""}`:this.hiddenInput.value=""}clear(){this.postcodeInput&&(this.postcodeInput.value=""),this.roadInput&&(this.roadInput.value=""),this.detailInput&&(this.detailInput.value=""),this.hiddenInput&&(this.hiddenInput.value="")}setValue(e,t,s){this.postcodeInput&&(this.postcodeInput.value=e||""),this.roadInput&&(this.roadInput.value=t||""),this.detailInput&&(this.detailInput.value=s||""),this.updateFullAddress()}}(function(){if(typeof document>"u"||document.getElementById("juso-search-style"))return;const e=document.createElement("style");e.id="juso-search-style",e.textContent=`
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
