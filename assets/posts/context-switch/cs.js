// Interactive figures for the context-switch post.
// Each <figure class="csv" data-viz="..."> is filled in by the matching builder.
(function () {
  'use strict';

  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function h(tag, cls, html) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function mount(fig, node) {
    var cap = fig.querySelector('figcaption');
    var fallback = fig.querySelector('.csv-fallback');
    if (fallback) fallback.remove();
    fig.insertBefore(node, cap);
  }

  // Run fn only while the figure is on screen (saves battery on long pages).
  function whenVisible(el, onShow, onHide) {
    if (!('IntersectionObserver' in window)) { onShow(); return; }
    new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) onShow(); else if (onHide) onHide(); });
    }, { threshold: 0.15 }).observe(el);
  }

  /* =====================================================================
   * 1. Timeline: one core, a CPU-bound task A and an I/O-bound task B
   * ===================================================================== */
  function buildTimeline(fig) {
    var T = 40; // ms shown
    // who: a | b | k (kernel switching); state per lane over time
    var cpu = [
      ['a', 0, 6], ['k', 6, 6.5, 'inv'], ['b', 6.5, 8.5], ['k', 8.5, 9, 'vol'],
      ['a', 9, 21], ['k', 21, 21.5, 'inv'], ['b', 21.5, 23], ['k', 23, 23.5, 'vol'],
      ['a', 23.5, 29.5], ['k', 29.5, 30, 'inv'], ['b', 30, 31.5], ['k', 31.5, 32, 'vol'],
      ['a', 32, 40]
    ];
    var laneA = [['run', 0, 6], ['wait', 6, 9], ['run', 9, 21], ['wait', 21, 23.5], ['run', 23.5, 29.5], ['wait', 29.5, 32], ['run', 32, 40]];
    var laneB = [['wait', 0, 6.5], ['run', 6.5, 8.5], ['block', 9, 21], ['run', 21.5, 23], ['block', 23.5, 28], ['wait', 28, 30], ['run', 30, 31.5], ['block', 32, 40]];
    // [time, label, row]; row 0 = lower, 1 = upper. Plain ticks have no label.
    var events = [
      [6, 'A 슬라이스 끝', 0], [8.5, 'B read() 대기', 1], [12, '틱'], [16, '틱'],
      [20.6, 'I/O 완료 → B 깨움', 0], [23, 'B read() 대기', 1], [28, 'I/O 완료', 0], [29.5, '틱'], [31.5, 'B read() 대기', 1]
    ];
    var narr = [
      [0, 'A(계산 위주)가 CPU를 쓰고 있다. B는 실행 대기열에서 기다린다.'],
      [6, '타이머 틱에서 A의 타임 슬라이스가 끝났다 → 커널이 A를 내리고 B를 올린다 (비자발적 전환).'],
      [6.5, 'B가 실행된다. 요청 하나를 처리하고…'],
      [8.5, 'B가 read()에서 데이터를 기다리며 스스로 잠든다 → 자발적 전환.'],
      [9, 'B는 잠들어 있으니 실행할 태스크는 A뿐이다. 틱이 와도 바꿀 상대가 없어 A가 계속 달린다.'],
      [20.6, '디스크/네트워크 인터럽트가 B를 깨운다. B는 CPU를 적게 썼으니 A를 밀어내고 바로 들어간다.'],
      [23, 'B가 다시 I/O를 기다리며 잠든다.'],
      [28, 'I/O가 끝나 B가 깨어났지만, 이번엔 A의 차례가 끝날 때까지 기다린다.'],
      [29.5, '틱에서 A를 내리고 기다리던 B를 올린다.'],
      [32, '한 코어가 이렇게 몇 ms 단위로 번갈아 실행해 둘이 동시에 도는 것처럼 보인다.']
    ];

    var root = h('div');
    root.innerHTML =
      '<div class="csv-head"><span class="csv-title">한 코어, 두 태스크 (40ms)</span>' +
      '<span class="csv-legend"><span><i style="background:var(--a)"></i>A 실행</span>' +
      '<span><i style="background:var(--b)"></i>B 실행</span>' +
      '<span><i style="background:var(--k)"></i>커널(전환)</span>' +
      '<span><i style="border:1.5px solid var(--k);opacity:.6"></i>실행 대기</span>' +
      '<span><i style="border:1.5px dashed var(--k);background:var(--k-soft)"></i>I/O 대기(잠듦)</span></span></div>';

    var board = h('div', 'tl-board');
    var evRow = h('div', 'tl-events');
    var lanes = [
      ['CPU', cpu.map(function (s) { return [s[0] === 'k' ? 'run-k' : 'run-' + s[0], s[1], s[2]]; })],
      ['A', laneA.map(function (s) { return [s[0] === 'run' ? 'run-a' : s[0], s[1], s[2]]; })],
      ['B', laneB.map(function (s) { return [s[0] === 'run' ? 'run-b' : s[0], s[1], s[2]]; })]
    ];
    board.appendChild(evRow);
    var futures = [];
    lanes.forEach(function (lane) {
      var row = h('div', 'tl-lane');
      row.appendChild(h('div', 'tl-name', lane[0]));
      var track = h('div', 'tl-track');
      lane[1].forEach(function (s) {
        var seg = h('div', 'tl-seg ' + s[0]);
        seg.style.left = (s[1] / T * 100) + '%';
        seg.style.width = ((s[2] - s[1]) / T * 100) + '%';
        track.appendChild(seg);
      });
      var fut = h('div', 'tl-future');
      track.appendChild(fut);
      futures.push(fut);
      row.appendChild(track);
      board.appendChild(row);
    });
    var overlay = h('div', 'tl-overlay');
    var head = h('div', 'tl-head');
    overlay.appendChild(head);
    board.appendChild(overlay);

    var evEls = events.map(function (e) {
      var isTick = /^틱$/.test(e[1]);
      var el = h('span', isTick ? 'tl-tick' : 'tl-ev' + (e[2] ? ' up' : ''), isTick ? '' : esc(e[1]));
      el.style.left = (e[0] / T * 100) + '%';
      if (!isTick) el.title = e[1];
      if (isTick) el.title = '타이머 틱';
      evRow.appendChild(el);
      return { t: e[0], el: el, tick: isTick };
    });

    var axis = h('div', 'tl-axis');
    for (var t = 0; t <= T; t += 8) {
      var lab = h('span', null, t + 'ms');
      lab.style.left = (t / T * 100) + '%';
      axis.appendChild(lab);
    }
    board.appendChild(axis);
    root.appendChild(board);

    var now = h('div', 'tl-now');
    root.appendChild(now);
    var stats = h('div', 'tl-stats');
    stats.innerHTML =
      '<div class="tl-stat"><b data-k="a">0.0</b><span>A 실행 (ms)</span></div>' +
      '<div class="tl-stat"><b data-k="b">0.0</b><span>B 실행 (ms)</span></div>' +
      '<div class="tl-stat"><b data-k="inv">0</b><span>비자발적 전환</span></div>' +
      '<div class="tl-stat"><b data-k="vol">0</b><span>자발적 전환</span></div>';
    root.appendChild(stats);

    var ctr = h('div', 'csv-row');
    ctr.style.marginTop = '12px';
    var playBtn = h('button', 'csv-btn is-primary', '일시정지');
    playBtn.type = 'button';
    var slowBtn = h('button', 'csv-btn', '느리게');
    slowBtn.type = 'button';
    slowBtn.setAttribute('aria-pressed', 'false');
    var resetBtn = h('button', 'csv-btn', '처음부터');
    resetBtn.type = 'button';
    ctr.appendChild(playBtn);
    ctr.appendChild(slowBtn);
    ctr.appendChild(resetBtn);
    root.appendChild(ctr);
    mount(fig, root);

    var statEl = {};
    stats.querySelectorAll('b').forEach(function (b) { statEl[b.getAttribute('data-k')] = b; });

    var cur = 0, playing = !reduceMotion, slow = false, visible = false, last = 0, raf = 0, hold = 0;

    function render() {
      var pct = cur / T * 100;
      head.style.left = pct + '%';
      futures.forEach(function (f) { f.style.left = pct + '%'; });
      var ra = 0, rb = 0, inv = 0, vol = 0;
      cpu.forEach(function (s) {
        var d = Math.max(0, Math.min(cur, s[2]) - s[1]);
        if (s[0] === 'a') ra += d;
        if (s[0] === 'b') rb += d;
        if (s[0] === 'k' && cur >= s[1]) { if (s[3] === 'inv') inv++; else vol++; }
      });
      statEl.a.textContent = ra.toFixed(1);
      statEl.b.textContent = rb.toFixed(1);
      statEl.inv.textContent = inv;
      statEl.vol.textContent = vol;
      evEls.forEach(function (e) { if (!e.tick) e.el.classList.toggle('is-past', cur >= e.t); });
      var text = narr[0][1];
      narr.forEach(function (n) { if (cur >= n[0]) text = n[1]; });
      if (now.textContent !== text) now.textContent = text;
    }

    function frame(ts) {
      raf = 0;
      if (!playing || !visible) return;
      var dt = last ? Math.min(100, ts - last) : 0;
      last = ts;
      if (hold > 0) {
        hold -= dt;
        if (hold <= 0) cur = 0;
      } else {
        cur += dt / 1000 * (slow ? 1.2 : 3.2); // simulated ms per real second
        if (cur >= T) { cur = T; hold = 1800; }
      }
      render();
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (!raf && playing && visible) { last = 0; raf = requestAnimationFrame(frame); }
    }

    playBtn.addEventListener('click', function () {
      playing = !playing;
      playBtn.textContent = playing ? '일시정지' : '재생';
      if (playing && cur >= T) { cur = 0; hold = 0; }
      start();
    });
    slowBtn.addEventListener('click', function () {
      slow = !slow;
      slowBtn.setAttribute('aria-pressed', String(slow));
    });
    resetBtn.addEventListener('click', function () {
      cur = 0;
      hold = 0;
      render();
      start();
    });
    if (!playing) { playBtn.textContent = '재생'; cur = T; }
    render();
    whenVisible(fig, function () { visible = true; start(); }, function () { visible = false; });
  }

  /* =====================================================================
   * 2. Step-through: registers and kernel stacks, step by step
   * ===================================================================== */
  // Example values. Kernel stack addresses: ffffc900 + low 32 bits.
  var TOP_A = 0x00a4c000, TOP_B = 0x00b5c000;
  function kaddr(lo) { return 'ffffc900' + ('00000000' + (lo >>> 0).toString(16)).slice(-8); }
  function grp(v) { return v.replace(/(.{4})(?=.)/g, '$1 '); }

  var USER = {
    a: { RIP: '0000555555555189', RSP: '00007ffde3a1c9f0', RFLAGS: '0000000000000246', CS: '0033', SS: '002b',
         RAX: '000000000000002a', RDI: '00007ffde3a1ca00', RSI: '0000000000000010', RBX: '00005555555592a0',
         RBP: '00007ffde3a1ca20', R12: '0000000000000003', R13: '00007ffde3a1cb18', R14: '0000555555557dd8', R15: '00007f3a1c47b040',
         RCX: '0000000000000000', RDX: '00007ffde3a1cb28', R8: '0000000000000001', R9: '00007f3a1c4e1380',
         R10: '0000000000000004', R11: '0000000000000206', FS: '00007f3a1c2f8740' },
    b: { RIP: '00005566aa001b42', RSP: '00007ffc11b2e6a8', RFLAGS: '0000000000000202', CS: '0033', SS: '002b',
         RAX: '0000000000001000', RDI: '00005566aa204010', RSI: '00007ffc11b2e6c0', RBX: '00005566aa2042a0',
         RBP: '00007ffc11b2e700', R12: '00005566aa0011e0', R13: '00007ffc11b2e7f0', R14: '0000000000000000', R15: '0000000000000000',
         RCX: '00007ffc11b2e6b8', RDX: '0000000000000400', R8: '0000000000000000', R9: '000000000000000f',
         R10: '0000000000000022', R11: '0000000000000246', FS: '00007f9b01c62640' }
  };
  var KERN_SAVED = { // callee-saved values of the kernel code at switch time
    a: { RBP: kaddr(TOP_A - 0x170), RBX: 'ffff888104a3c000', R12: 'ffff88813bd2c3c0', R13: '0000000000000000', R14: 'ffff888104a3c000', R15: '0000000000000000' },
    b: { RBP: kaddr(TOP_B - 0x170), RBX: 'ffff888107f1a000', R12: 'ffff88813bd2c3c0', R13: '0000000000000000', R14: 'ffff888107f1a000', R15: '0000000000000000' }
  };
  var TASK = { a: 'ffff888104a3c000', b: 'ffff888107f1a000' };
  var CR3 = { a: '000000010a2b6001', b: '000000011c4e7002' };
  var SYM = {
    entry: 'ffffffff82001610', handler: 'ffffffff81f3c2a0', sched: 'ffffffff81f4a3d0',
    ctx: 'ffffffff81f4a7e5', swasm: 'ffffffff810033c0', swc: 'ffffffff81036120', exit: 'ffffffff82001a40'
  };
  var GPR15 = ['RDI', 'RSI', 'RDX', 'RCX', 'RAX', 'R8', 'R9', 'R10', 'R11', 'RBX', 'RBP', 'R12', 'R13', 'R14', 'R15'];
  var CALLEE = ['RBP', 'RBX', 'R12', 'R13', 'R14', 'R15'];
  var REG_ROWS = [
    ['RIP'], ['RSP'], ['RFLAGS'], ['CS'], ['SS'],
    ['RAX', 1], ['RDI'], ['RSI'],
    ['RBX', 1], ['RBP'], ['R12'], ['R13'], ['R14'], ['R15'],
    ['CR3', 1], ['GS.base'], ['FS.base'], ['FPU']
  ];

  function frameFor(who) {
    // A full kernel stack of a task that was preempted from user mode.
    var u = USER[who], k = KERN_SAVED[who];
    return [
      { id: 'hw', g: 'hw', label: '하드웨어 프레임 (CPU가 push)', own: who, cols: 1,
        cells: [['ss', '0x2b'], ['rsp', u.RSP.replace(/^0+/, '')], ['rflags', '0x' + u.RFLAGS.replace(/^0+/, '')], ['cs', '0x33'], ['rip', u.RIP.replace(/^0+/, '')]] },
      { id: 'orig', g: 'orig', label: 'orig_ax', own: 'k', cols: 1, cells: [['orig_ax', '-1']] },
      { id: 'gpr', g: 'gpr', label: 'pt_regs 범용 레지스터 15개', own: who, cols: 3,
        cells: GPR15.map(function (r) { return [r.toLowerCase(), short(u[r])]; }) },
      { id: 'cf', g: 'cf', label: 'C 호출 프레임', own: 'k', cols: 1,
        cells: [['…', 'exit_to_user_mode_loop → schedule → __schedule → context_switch']] },
      { id: 'ret', g: 'ret', label: '복귀 주소 (call __switch_to_asm)', own: 'k', cols: 1, cells: [['ret', 'context_switch+0x1a5']] },
      { id: 'itf', g: 'itf', label: 'inactive_task_frame (피호출자 저장)', own: who, cols: 2,
        cells: CALLEE.map(function (r) { return [r.toLowerCase(), short(k[r])]; }) }
    ];
  }

  function short(v) {
    var s = v.replace(/^0+/, '');
    if (!s) return '0';
    return s.length > 12 ? s.slice(0, 4) + '…' + s.slice(-6) : s;
  }

  function regs(owner) {
    var u = USER[owner], r = {};
    ['RIP', 'RSP', 'RFLAGS', 'CS', 'SS', 'RAX', 'RDI', 'RSI', 'RBX', 'RBP', 'R12', 'R13', 'R14', 'R15'].forEach(function (n) {
      r[n] = [u[n], owner];
    });
    r.CR3 = [CR3[owner], owner];
    r['GS.base'] = ['0000000000000000', owner];
    r['FS.base'] = [u.FS, owner];
    r.FPU = ['XMM/YMM: ' + owner.toUpperCase() + '의 값', owner];
    return r;
  }

  var CODE = {
    userA: ['A의 사용자 코드 (예시)', [
      'while (running) {',
      '    n = compress(buf, len);   // ← 여기를 실행 중',
      '    total += n;',
      '}'], 'c'],
    hw: ['CPU가 하는 일 (Intel SDM 3권, 의사 코드)', [
      '; CPL 3 → 0: 커널 스택으로 바꾼다',
      'tmp_SS ← SS, tmp_RSP ← RSP   ; 사용자 값을 잠시 보관',
      'RSP ← TSS.RSP0',
      'push tmp_SS          ; 사용자 SS',
      'push tmp_RSP         ; 사용자 RSP',
      'push RFLAGS',
      'push CS              ; 사용자 CS (0x33)',
      'push RIP             ; 다음에 실행할 사용자 명령',
      'RFLAGS.IF ← 0        ; 인터럽트 금지',
      'CS:RIP ← IDT[0xec]   ; LOCAL_TIMER_VECTOR'], 'asm'],
    entry: ['arch/x86/entry/entry_64.S (idtentry, error_entry · PTI 꺼짐 기준 요약)', [
      'asm_sysvec_apic_timer_interrupt:   ; idtentry 매크로가 만든 진입점',
      '	pushq	$-1                 ; orig_ax',
      '	call	error_entry',
      '	movq	%rax, %rsp            ; 태스크의 커널 스택으로 옮겨 탐',
      '	movq	%rsp, %rdi            ; pt_regs* → 첫 인자',
      '	call	sysvec_apic_timer_interrupt',
      '',
      'error_entry:',
      '	PUSH_AND_CLEAR_REGS save_ret=1  ; 15개 push 후 0으로 지움',
      '	swapgs                    ; GS.base ↔ 커널 per-CPU',
      '	jmp	sync_regs             ; pt_regs를 태스크 스택에 복사'], 'asm'],
    tick: ['kernel/sched/fair.c (EEVDF, 요약)', [
      'static void update_curr(struct cfs_rq *cfs_rq)',
      '{',
      '	curr->vruntime += calc_delta_fair(delta_exec, curr);',
      '	update_deadline(cfs_rq, curr);',
      '}',
      'static void update_deadline(struct cfs_rq *cfs_rq, struct sched_entity *se)',
      '{',
      '	if ((s64)(se->vruntime - se->deadline) < 0)',
      '		return;              /* 아직 슬라이스가 남음 */',
      '	se->deadline = se->vruntime + calc_delta_fair(se->slice, se);',
      '	if (cfs_rq->nr_running > 1)',
      '		resched_curr(rq_of(cfs_rq));   /* TIF_NEED_RESCHED */',
      '}'], 'c'],
    exitloop: ['kernel/entry/common.c', [
      'static unsigned long exit_to_user_mode_loop(struct pt_regs *regs,',
      '					    unsigned long ti_work)',
      '{',
      '	while (ti_work & EXIT_TO_USER_MODE_WORK) {',
      '		local_irq_enable_exit_to_user(ti_work);',
      '		if (ti_work & _TIF_NEED_RESCHED)',
      '			schedule();',
      '		...'], 'c'],
    schedule: ['kernel/sched/core.c: __schedule()', [
      '	next = pick_next_task(rq, prev, &rf);',
      '	clear_tsk_need_resched(prev);',
      '	...',
      '	if (likely(prev != next)) {',
      '		rq->nr_switches++;',
      '		RCU_INIT_POINTER(rq->curr, next);',
      '		...',
      '		rq = context_switch(rq, prev, next, &rf);'], 'c'],
    ctx: ['kernel/sched/core.c: context_switch()', [
      '	if (!next->mm) {                  // 커널 스레드로',
      '		enter_lazy_tlb(prev->active_mm, next);',
      '		next->active_mm = prev->active_mm;',
      '		...',
      '	} else {                          // 사용자 태스크로',
      '		...',
      '		switch_mm_irqs_off(prev->active_mm, next->mm, next);',
      '		...',
      '	}',
      '	/* Here we just switch the register state and the stack. */',
      '	switch_to(prev, next, prev);',
      '	barrier();',
      '	return finish_task_switch(prev);'], 'c'],
    swasm: ['arch/x86/entry/entry_64.S: __switch_to_asm', [
      '	pushq	%rbp',
      '	pushq	%rbx',
      '	pushq	%r12',
      '	pushq	%r13',
      '	pushq	%r14',
      '	pushq	%r15',
      '	movq	%rsp, TASK_threadsp(%rdi)   ; prev->thread.sp = rsp',
      '	movq	TASK_threadsp(%rsi), %rsp   ; rsp = next->thread.sp',
      '	movq	TASK_stack_canary(%rsi), %rbx',
      '	movq	%rbx, PER_CPU_VAR(...stack_canary)',
      '	FILL_RETURN_BUFFER ...          ; Spectre 대응 (RSB)',
      '	popq	%r15',
      '	popq	%r14',
      '	popq	%r13',
      '	popq	%r12',
      '	popq	%rbx',
      '	popq	%rbp',
      '	jmp	__switch_to'], 'asm'],
    swc: ['arch/x86/kernel/process_64.c: __switch_to() 요약', [
      '	if (!test_thread_flag(TIF_NEED_FPU_LOAD))',
      '		switch_fpu_prepare(prev_fpu, cpu);   // XSAVE: A의 FPU 저장',
      '	save_fsgs(prev_p);                     // A의 FS/GS base 저장',
      '	load_TLS(next, cpu);',
      '	...',
      '	x86_fsgsbase_load(prev, next);         // FS.base ← B의 TLS',
      '	x86_pkru_load(prev, next);',
      '	raw_cpu_write(pcpu_hot.current_task, next_p);',
      '	raw_cpu_write(pcpu_hot.top_of_stack, task_top_of_stack(next_p));',
      '	switch_fpu_finish();                   // TIF_NEED_FPU_LOAD 설정',
      '	...',
      '	return prev_p;                         // ret → B의 복귀 주소'], 'c'],
    exit: ['arch/x86/entry/entry_64.S (복귀 경로 · PTI 꺼짐 기준 요약)', [
      'swapgs_restore_regs_and_return_to_usermode:',
      '	POP_REGS                  ; pt_regs → 범용 레지스터 15개',
      '	add	$8, %rsp               ; orig_ax 건너뛰기',
      '	swapgs                    ; GS.base ← 사용자 값',
      '	iretq                     ; RIP, CS, RFLAGS, RSP, SS 복원'], 'asm']
  };

  var PHASES = ['사용자 모드', '인터럽트 진입', '스케줄러', '주소 공간', '스택 교체', '복귀'];

  function buildSteps() {
    var s = {
      regs: regs('a'),
      stacks: { a: [], b: frameFor('b').map(function (f) { f.dim = true; return f; }) },
      rspOn: null,             // 'a' | 'b' | null (user stack)
      sp: { a: '—', b: kaddr(TOP_B - 0x1f0) },
      spValid: { a: false, b: true },
      pcpu: { current: 'a', top: 'a' },
      flags: { resched: false, fpu: false },
      irq: 1,
      mode: 3
    };
    var steps = [];
    function snap(meta) {
      var copy = JSON.parse(JSON.stringify(s));
      copy.meta = meta;
      steps.push(copy);
      // Entries marked gone are shown struck through once, then removed.
      ['a', 'b'].forEach(function (k) {
        s.stacks[k] = s.stacks[k].filter(function (f) { return !f.gone; });
        s.stacks[k].forEach(function (f) { f.cells && f.cells.forEach(function (c) { if (c[2] === 'gone') c[2] = 'x'; }); delete f.isNew; });
        s.stacks[k].forEach(function (f) { f.cells = f.cells.filter(function (c) { return c[2] !== 'x'; }); });
      });
    }
    function set(name, v, own) { s.regs[name] = [v, own]; }
    function push(who, f) { f.isNew = true; s.stacks[who].push(f); }

    var fa = frameFor('a');

    snap({ ph: 0, code: 'userA', hl: [1], title: 'A가 사용자 모드에서 실행 중',
      desc: '지금 CPU 레지스터는 전부 A의 값이다(파란 점). 오른쪽의 B는 예전에 선점당하면서 <b>자기 커널 스택에 레지스터를 남겨 두고</b> 멈춰 있다. <code>B.thread.sp</code>가 그 더미의 꼭대기를 가리킨다.' });

    // 1. Timer interrupt arrives, CPU switches to the kernel stack.
    set('RSP', kaddr(TOP_A), 'k');
    s.rspOn = 'a';
    s.mode = 0;
    snap({ ph: 1, code: 'hw', hl: [0, 1, 2], title: '타이머 인터럽트: 커널 스택으로',
      desc: 'Local APIC 타이머가 벡터 <code>0xec</code> 인터럽트를 건다. CPU는 하던 명령을 끝내고, 권한이 3→0으로 바뀌므로 <b>TSS에 적힌 RSP0으로 스택을 바꾼다</b>. 사용자 스택은 신뢰할 수 없기 때문이다. (요즘 리눅스에서 RSP0은 CPU별 엔트리 스택이고, 곧 A의 커널 스택으로 옮겨 탄다. 그림은 그 결과만 보여 준다.)' });

    // 2. Hardware frame.
    push('a', fa[0]);
    set('RSP', kaddr(TOP_A - 0x28), 'k');
    set('RIP', SYM.entry, 'k');
    set('CS', '0010', 'k');
    set('SS', '0000', 'k');
    set('RFLAGS', '0000000000000046', 'k');
    s.irq = 0;
    snap({ ph: 1, code: 'hw', hl: [3, 4, 5, 6, 7, 8, 9], title: 'CPU가 하드웨어 프레임 5칸을 push',
      desc: 'CPU가 직접 <code>SS, RSP, RFLAGS, CS, RIP</code>를 커널 스택에 쌓는다. 이 다섯 개가 있어야 나중에 <code>iretq</code> 한 번으로 사용자 모드에 돌아갈 수 있다. 그리고 IDT에서 찾은 핸들러로 점프한다. CS는 커널 코드(<code>0x10</code>)가 되고, 64비트 모드 규칙에 따라 SS는 널 셀렉터가 되며, IF가 꺼져 다른 인터럽트가 끼어들지 못한다.' });

    // 3. pt_regs: orig_ax + 15 GPRs, swapgs, registers cleared.
    push('a', fa[1]);
    push('a', fa[2]);
    set('RSP', kaddr(TOP_A - 0xa8), 'k');
    // CLEAR_REGS zeroes everything except RAX and RDI; sync_regs() returns
    // the pt_regs address on the task stack in RAX, which becomes RDI.
    GPR15.forEach(function (r) { if (s.regs[r] && r !== 'RAX' && r !== 'RDI') set(r, '0000000000000000', 'z'); });
    set('GS.base', 'ffff88813bc00000', 'k');
    set('RAX', kaddr(TOP_A - 0xa8), 'k');
    set('RDI', kaddr(TOP_A - 0xa8), 'k');
    snap({ ph: 1, code: 'entry', hl: [1, 3, 4, 8, 9, 10], title: '엔트리 코드가 나머지 15개를 저장 → pt_regs 완성',
      desc: '엔트리 코드가 <code>orig_ax</code>와 범용 레지스터 15개를 push한다. 하드웨어 프레임과 합친 168바이트가 <code>struct pt_regs</code>, 즉 <b>A의 사용자 모드 상태 전체</b>다. 저장한 뒤 RAX·RDI를 뺀 레지스터를 0으로 지워 투기적 실행 공격에 쓰이지 않게 하고, <code>swapgs</code>로 GS.base를 커널의 CPU별 영역으로 바꾼다. 마지막으로 pt_regs의 주소를 첫 인자(RDI)로 넘겨 C 핸들러를 부른다.' });

    // 4. Scheduler tick decides A has had enough.
    set('RIP', SYM.handler, 'k');
    s.flags.resched = true;
    snap({ ph: 1, code: 'tick', hl: [2, 3, 7, 10, 11], title: '스케줄러 틱: A의 차례가 끝났다',
      desc: '타이머 핸들러가 스케줄러 틱을 실행한다. EEVDF(6.6부터 쓰는 공정 스케줄러)는 A의 가상 실행 시간(<code>vruntime</code>)이 데드라인을 넘었는지 본다. 넘었고 다른 태스크도 기다리고 있으니 <b>TIF_NEED_RESCHED 플래그만 세운다</b>. 아직 아무것도 바꾸지 않았다.' });

    // 5. On the way out: schedule().
    push('a', fa[3]);
    set('RIP', SYM.sched, 'k');
    set('RSP', kaddr(TOP_A - 0x1b8), 'k');
    set('RFLAGS', '0000000000000246', 'k');
    s.irq = 1;
    snap({ ph: 2, code: 'exitloop', hl: [5, 6], title: '사용자 모드로 돌아가기 직전, schedule()',
      desc: '핸들러가 끝나고 사용자 모드로 돌아가려는 길목에서 커널은 플래그를 확인한다. <code>TIF_NEED_RESCHED</code>가 서 있으니 인터럽트를 다시 켠 상태(IF=1)로 <code>schedule()</code>을 부른다. 여기서부터는 평범한 C 함수 호출이라 A의 커널 스택에 호출 프레임이 쌓인다.' });

    // 6. pick_next_task -> B.
    set('RIP', SYM.sched, 'k');
    set('RFLAGS', '0000000000000046', 'k');
    s.irq = 0;
    s.flags.resched = false;
    snap({ ph: 2, code: 'schedule', hl: [0, 1, 5, 7], title: '__schedule(): 다음은 B',
      desc: '<code>__schedule()</code>은 런큐 락을 잡으며 인터럽트를 다시 끈다. <code>pick_next_task()</code>가 B를 고른다. EEVDF는 아직 공정한 몫을 다 받지 못한(eligible) 태스크들 중 가상 데드라인이 가장 이른 것을 고른다. 이어서 <code>context_switch(rq, prev=A, next=B)</code>로 넘어간다. 이 함수는 <code>__schedule()</code> 안에 인라인으로 펼쳐지므로 실제 call은 없다.' });

    // 7. CR3.
    set('CR3', CR3.b, 'b');
    snap({ ph: 3, code: 'ctx', hl: [6], title: '주소 공간 교체: CR3 ← B의 페이지 테이블',
      desc: '<code>switch_mm_irqs_off()</code>가 CR3에 B의 최상위 페이지 테이블 주소를 쓴다. 이 순간부터 사용자 영역 주소는 B의 메모리를 가리킨다. 그래도 커널이 멀쩡히 돌아가는 건 <b>모든 프로세스의 페이지 테이블이 커널 영역을 똑같이 매핑</b>하기 때문이다. 낮은 12비트의 PCID(여기선 2) 덕분에, 이 CPU가 B의 주소 공간을 최근에 썼고 그 뒤로 무효화가 없었다면 TLB를 비우지 않는다(CR3에 "비우지 마" 비트를 세워 쓴다). 같은 프로세스의 스레드끼리 바꿀 때는 mm이 같아 이 단계를 아예 건너뛴다.' });

    // 8. call __switch_to_asm.
    push('a', fa[4]);
    set('RSP', kaddr(TOP_A - 0x1c0), 'k');
    set('RIP', SYM.swasm, 'k');
    set('RDI', TASK.a, 'k');
    set('RSI', TASK.b, 'k');
    snap({ ph: 4, code: 'ctx', hl: [10], title: 'switch_to(): call이 복귀 주소를 push',
      desc: '<code>switch_to()</code> 매크로는 <code>__switch_to_asm(prev, next)</code>를 호출한다. 호출 규약에 따라 첫 인자(A의 <code>task_struct</code> 주소)는 RDI, 둘째 인자(B)는 RSI에 담긴다. <code>call</code> 명령이 <b>돌아올 주소(context_switch 안, switch_to 바로 다음)</b>를 A의 스택에 push한다. A가 나중에 다시 선택되면 정확히 이 주소로 돌아온다.' });

    // 9. push callee-saved.
    push('a', fa[5]);
    CALLEE.forEach(function (r) { set(r, KERN_SAVED.a[r], 'k'); });
    set('RSP', kaddr(TOP_A - 0x1f0), 'k');
    snap({ ph: 4, code: 'swasm', hl: [0, 1, 2, 3, 4, 5], title: '피호출자 저장 레지스터 6개 push',
      desc: '<code>rbp, rbx, r12–r15</code>만 저장한다. System V AMD64 호출 규약에서 이 여섯 개는 "호출된 쪽이 보존해야 하는" 레지스터다. 나머지(rax, rcx, rdx, rsi, rdi, r8–r11)는 호출한 쪽이 이미 망가질 것을 각오한 값이라 저장할 필요가 없다. <b>커널 입장에서 컨텍스트 스위치는 그냥 함수 호출 하나</b>로 보이게 설계되어 있다.' });

    // 10. save RSP into A.thread.sp.
    s.sp.a = kaddr(TOP_A - 0x1f0);
    s.spValid.a = true;
    snap({ ph: 4, code: 'swasm', hl: [6], title: 'A.thread.sp ← RSP',
      desc: '현재 스택 꼭대기 주소를 A의 <code>task_struct.thread.sp</code>에 적는다. A의 모든 상태가 이제 "커널 스택 + 이 포인터 하나"로 요약된다. A를 다시 깨우려면 이 값만 RSP에 넣으면 된다.' });

    // 11. THE switch.
    set('RSP', s.sp.b, 'b');
    s.rspOn = 'b';
    s.stacks.b.forEach(function (f) { f.dim = false; });
    snap({ ph: 4, code: 'swasm', hl: [7, 8, 9, 10], title: '★ RSP ← B.thread.sp: 스택이 바뀌는 순간',
      desc: '<b>컨텍스트 스위치의 본체는 이 <code>mov</code> 한 줄이다.</b> RIP는 여전히 같은 <code>__switch_to_asm</code> 안이지만, 이제부터 pop과 ret이 읽는 스택은 B의 것이다. 이어서 스택 보호용 카나리 값도 B의 것으로 바꾸고, Spectre 대응으로 리턴 스택 버퍼(RSB)를 채운다.' });

    // 12. pop B's callee-saved.
    var itfB = s.stacks.b[s.stacks.b.length - 1];
    itfB.gone = true;
    s.spValid.b = false;
    CALLEE.forEach(function (r) { set(r, KERN_SAVED.b[r], 'b'); });
    set('RSP', kaddr(TOP_B - 0x1c0), 'b');
    snap({ ph: 4, code: 'swasm', hl: [11, 12, 13, 14, 15, 16], title: 'B의 피호출자 저장 레지스터 6개 pop',
      desc: 'B가 예전에 멈출 때 push해 둔 여섯 값을 거꾸로 pop한다. <code>rbp, rbx, r12–r15</code>가 B의 커널 코드가 쓰던 값으로 돌아왔다(주황 점).' });

    // 13. __switch_to: FPU, FS, per-CPU.
    set('RIP', SYM.swc, 'k');
    set('FS.base', USER.b.FS, 'b');
    set('FPU', 'XMM/YMM: A의 값 (A 쪽에 저장됨)', 'a');
    s.pcpu.current = 'b';
    s.pcpu.top = 'b';
    s.flags.fpu = true;
    snap({ ph: 4, code: 'swc', hl: [1, 2, 5, 7, 8, 9], title: 'jmp __switch_to: 나머지 상태 정리',
      desc: 'C 함수 <code>__switch_to()</code>가 나머지를 맞춘다. A의 FPU/SIMD 레지스터는 <code>XSAVE</code>로 A의 <code>fpstate</code>에 저장한다. FS.base(스레드 로컬 저장소 포인터)는 B의 값으로 바꾼다. CPU별 변수 <code>current_task</code>와 <code>top_of_stack</code>도 B로 바꾼다. B의 FPU 값은 <b>지금 바로 복원하지 않고</b> <code>TIF_NEED_FPU_LOAD</code> 표시만 해 둔다(5.2부터). 사용자 모드로 돌아가기 전에는 커널이 FPU를 쓰지 않으니 미뤄도 된다.' });

    // 14. ret into B's context_switch.
    var retB = s.stacks.b[s.stacks.b.length - 1];
    retB.gone = true;
    set('RSP', kaddr(TOP_B - 0x1b8), 'b');
    set('RIP', SYM.ctx, 'b');
    snap({ ph: 4, code: 'ctx', hl: [11, 12], title: 'ret: B는 자기가 부른 switch_to()에서 돌아온다',
      desc: '<code>__switch_to()</code>의 <code>ret</code>이 B 스택의 복귀 주소를 pop한다. B 입장에서는 <b>예전에 자기가 호출한 <code>switch_to()</code>가 이제야 리턴</b>한 것이다. 그 사이 무슨 일이 있었는지 B는 모른다. 갓 생성된 태스크라면 이 자리에 <code>copy_thread()</code>가 미리 넣어 둔 <code>ret_from_fork_asm</code> 주소가 있어 그리로 간다.' });

    // 15. back to the exit path: FPU restore and POP_REGS.
    s.stacks.b = s.stacks.b.filter(function (f) { return f.g !== 'cf'; });
    var gprB = s.stacks.b.filter(function (f) { return f.g === 'gpr'; })[0];
    var origB = s.stacks.b.filter(function (f) { return f.g === 'orig'; })[0];
    gprB.gone = true;
    origB.gone = true;
    GPR15.forEach(function (r) { if (s.regs[r]) set(r, USER.b[r], 'b'); });
    set('FPU', 'XMM/YMM: B의 값 (XRSTOR)', 'b');
    s.flags.fpu = false;
    set('RSP', kaddr(TOP_B - 0x28), 'b');
    set('RIP', SYM.exit, 'k');
    snap({ ph: 5, code: 'exit', hl: [1, 2], title: 'schedule()에서 빠져나와 pt_regs 복원',
      desc: 'B는 <code>schedule()</code>에서 리턴해 원래 가던 길, 즉 사용자 모드로 돌아가는 길을 마저 간다. <code>finish_task_switch()</code>가 런큐 락을 풀며 인터럽트를 켜고, 사용자 모드로 나가기 직전에 다시 끈다. <code>TIF_NEED_FPU_LOAD</code>가 서 있으니 <code>XRSTOR</code>로 B의 FPU 값을 넣는다. 이어서 <code>POP_REGS</code>가 pt_regs에서 범용 레지스터 15개를 꺼낸다.' });

    // 16. swapgs + iretq.
    var hwB = s.stacks.b.filter(function (f) { return f.g === 'hw'; })[0];
    hwB.gone = true;
    set('GS.base', '0000000000000000', 'b');
    ['RIP', 'RSP', 'RFLAGS', 'CS', 'SS'].forEach(function (r) { set(r, USER.b[r], 'b'); });
    s.rspOn = null;
    s.mode = 3;
    s.irq = 1;
    snap({ ph: 5, code: 'exit', hl: [3, 4], title: 'swapgs; iretq: B가 사용자 모드로',
      desc: '<code>swapgs</code>로 GS.base를 사용자 값으로 되돌리고, <code>iretq</code>가 하드웨어 프레임 다섯 칸을 pop한다. RIP·RSP·RFLAGS·CS·SS가 B의 값이 되는 순간 CPU는 사용자 모드로 내려간다. <b>B는 예전에 인터럽트를 맞은 그 명령 바로 다음부터</b>, 아무 일도 없었던 것처럼 실행을 이어간다. 레지스터를 보면 전부 주황 점이다.' });

    return steps;
  }

  function buildStepper(fig) {
    var steps = buildSteps();
    var root = h('div', 'st');
    var phases = h('div', 'st-phases');
    var phaseBtns = PHASES.map(function (p, i) {
      var b = h('button', 'csv-phase', esc(p));
      b.type = 'button';
      b.addEventListener('click', function () {
        for (var k = 0; k < steps.length; k++) if (steps[k].meta.ph === i) { stop(); go(k); return; }
      });
      phases.appendChild(b);
      return b;
    });
    root.appendChild(phases);
    var prog = h('div', 'st-progress', '<span></span>');
    root.appendChild(prog);
    var head = h('div', 'st-stephead');
    var count = h('span', 'st-count');
    var title = h('span', 'st-title');
    head.appendChild(count);
    head.appendChild(title);
    root.appendChild(head);
    var desc = h('div', 'st-desc');
    desc.setAttribute('aria-live', 'polite');
    root.appendChild(desc);
    var status = h('div', 'st-status');
    root.appendChild(status);

    var grid = h('div', 'st-grid');
    var regPanel = h('div', 'st-panel regs', '<h5>CPU 레지스터 <small>값은 예시</small></h5>');
    var regList = h('div', 'st-regs');
    regPanel.appendChild(regList);
    var stA = h('div', 'st-panel', '<h5>A의 커널 스택 <small>16KB</small></h5>');
    var stB = h('div', 'st-panel', '<h5>B의 커널 스택 <small>16KB</small></h5>');
    var stackA = h('div', 'st-stack');
    var stackB = h('div', 'st-stack');
    stA.appendChild(stackA);
    stB.appendChild(stackB);
    grid.appendChild(regPanel);
    grid.appendChild(stA);
    grid.appendChild(stB);
    root.appendChild(grid);

    var mem = h('div', 'st-mem');
    root.appendChild(mem);
    var code = h('div', 'st-code');
    root.appendChild(code);

    var ctr = h('div', 'st-controls');
    var left = h('div', 'csv-row');
    var prevBtn = h('button', 'csv-btn', '← 이전');
    var playBtn = h('button', 'csv-btn is-primary', '자동 재생');
    var nextBtn = h('button', 'csv-btn', '다음 →');
    [prevBtn, playBtn, nextBtn].forEach(function (b) { b.type = 'button'; left.appendChild(b); });
    var resetBtn = h('button', 'csv-btn', '처음으로');
    resetBtn.type = 'button';
    left.appendChild(resetBtn);
    ctr.appendChild(left);
    ctr.appendChild(h('span', 'st-hint', '← → 키로도 넘길 수 있다'));
    root.appendChild(ctr);
    root.tabIndex = -1;
    mount(fig, root);

    var idx = -1, timer = 0;

    function own(o) { return o ? ' own-' + o : ''; }

    function renderRegs(st, prev) {
      regList.innerHTML = '';
      REG_ROWS.forEach(function (row) {
        var name = row[0], r = st.regs[name];
        var el = h('div', 'st-reg' + (row[1] ? ' sep' : '') + own(r[1]));
        var val = name === 'FPU' ? r[0] : grp(r[0]);
        el.innerHTML = '<span class="n">' + name + '</span><span class="v" title="' + esc(r[0]) + '">' + esc(val) +
          '</span><span class="o" aria-hidden="true"></span>';
        if (prev && (prev.regs[name][0] !== r[0] || prev.regs[name][1] !== r[1])) el.classList.add('is-changed');
        regList.appendChild(el);
      });
    }

    function renderStack(box, frames, who, st) {
      box.innerHTML = '';
      box.appendChild(h('div', 'st-stack-top', '높은 주소 (스택 시작) ' + kaddr(who === 'a' ? TOP_A : TOP_B)));
      if (!frames.length) {
        box.appendChild(h('div', 'st-empty', who === 'a' ? '비어 있음 (사용자 모드 실행 중)' : '비어 있음'));
      }
      frames.forEach(function (f) {
        var cls = 'st-group';
        if (f.own === 'a') cls += ' g-a';
        if (f.own === 'b') cls += ' g-b';
        if (f.isNew) cls += ' is-new';
        if (f.gone) cls += ' is-gone';
        if (f.dim) cls += ' is-dim';
        var g = h('div', cls);
        g.appendChild(h('div', 'st-group-label', esc(f.label)));
        var cells = h('div', 'st-cells');
        cells.style.setProperty('--cols', f.cols);
        f.cells.forEach(function (c, i) {
          var cell = h('div', 'st-cell', '<span class="n">' + esc(c[0]) + '</span><span class="v" title="' + esc(c[1]) + '">' + esc(c[1]) + '</span>');
          if (f.isNew && !reduceMotion) cell.style.animationDelay = (i * 25) + 'ms';
          if (f.isNew) cell.classList.add('is-new');
          cells.appendChild(cell);
        });
        g.appendChild(cells);
        box.appendChild(g);
      });
      if (st.rspOn === who) box.appendChild(h('div', 'st-ptr rsp', '↑ RSP'));
      if (st.spValid[who]) box.appendChild(h('div', 'st-ptr sp', '↑ ' + who.toUpperCase() + '.thread.sp'));
      box.appendChild(h('div', 'st-stack-bottom', '↓ 스택은 아래(낮은 주소)로 자란다'));
    }

    function memCell(label, value, o, changed) {
      return '<div class="st-memcell' + own(o) + (changed ? ' is-changed' : '') + '"><span>' + label + '</span><b>' + esc(value) + '</b></div>';
    }

    function renderMem(st, prev) {
      var c = function (path) {
        if (!prev) return false;
        var a = st, b = prev;
        path.forEach(function (p) { a = a[p]; b = b[p]; });
        return a !== b;
      };
      mem.innerHTML =
        memCell('A.thread.sp', st.sp.a === '—' ? '—' : grp(st.sp.a), st.sp.a === '—' ? '' : 'a', c(['sp', 'a'])) +
        memCell('B.thread.sp' + (st.spValid.b ? '' : ' (지난 값)'), grp(st.sp.b), st.spValid.b ? 'b' : '', c(['spValid', 'b'])) +
        memCell('per-CPU current_task', st.pcpu.current.toUpperCase() + '의 task_struct', st.pcpu.current, c(['pcpu', 'current'])) +
        memCell('per-CPU top_of_stack', (st.pcpu.top === 'a' ? 'A' : 'B') + '의 커널 스택', st.pcpu.top, c(['pcpu', 'top']));
    }

    function renderStatus(st) {
      var cur = st.pcpu.current;
      var mode = st.mode === 3 ? '사용자 모드 (CPL 3)' : '커널 모드 (CPL 0)';
      status.innerHTML =
        '<span class="st-pill' + own(st.mode === 3 ? cur : 'k') + '">권한<b>' + mode + '</b></span>' +
        '<span class="st-pill">인터럽트<b>' + (st.irq ? '허용 (IF=1)' : '금지 (IF=0)') + '</b></span>' +
        '<span class="st-pill' + (st.flags.resched ? ' is-on' : '') + '">TIF_NEED_RESCHED<b>' + (st.flags.resched ? 'ON' : 'off') + '</b></span>' +
        '<span class="st-pill' + (st.flags.fpu ? ' is-on' : '') + '">TIF_NEED_FPU_LOAD<b>' + (st.flags.fpu ? 'ON' : 'off') + '</b></span>';
    }

    function renderCode(meta) {
      var c = CODE[meta.code];
      var html = '<div class="st-code-file">' + esc(c[0]) + '</div>';
      c[1].forEach(function (line, i) {
        var at = -1;
        if (c[2] === 'asm') { var m = /(^|\s);/.exec(line); if (m) at = m.index + m[1].length; }
        else { var a = line.indexOf('//'), b = line.indexOf('/*'); at = a < 0 ? b : (b < 0 ? a : Math.min(a, b)); }
        var safe = at < 0 ? esc(line) : esc(line.slice(0, at)) + '<span class="c">' + esc(line.slice(at)) + '</span>';
        html += '<span class="st-code-line' + (meta.hl.indexOf(i) >= 0 ? ' is-hl' : '') + '">' + (safe || ' ') + '</span>';
      });
      code.innerHTML = html;
    }

    function go(i) {
      i = Math.max(0, Math.min(steps.length - 1, i));
      var st = steps[i], prev = i === idx + 1 ? steps[idx] : null;
      // Only animate pushes when moving forward one step.
      if (!prev) st = JSON.parse(JSON.stringify(st)), ['a', 'b'].forEach(function (k) { st.stacks[k].forEach(function (f) { delete f.isNew; }); });
      idx = i;
      count.textContent = (i + 1) + ' / ' + steps.length;
      title.textContent = st.meta.title;
      desc.innerHTML = st.meta.desc;
      prog.firstChild.style.width = ((i + 1) / steps.length * 100) + '%';
      phaseBtns.forEach(function (b, k) {
        b.classList.toggle('is-active', k === st.meta.ph);
        b.classList.toggle('is-done', k < st.meta.ph);
      });
      renderStatus(st);
      renderRegs(st, prev);
      renderStack(stackA, st.stacks.a, 'a', st);
      renderStack(stackB, st.stacks.b, 'b', st);
      renderMem(st, prev);
      renderCode(st.meta);
      prevBtn.disabled = i === 0;
      nextBtn.disabled = i === steps.length - 1;
    }

    function stop() {
      clearInterval(timer);
      timer = 0;
      playBtn.textContent = '자동 재생';
    }

    function play() {
      if (idx >= steps.length - 1) go(0);
      playBtn.textContent = '일시정지';
      timer = setInterval(function () {
        if (idx >= steps.length - 1) { stop(); return; }
        go(idx + 1);
      }, 4200);
    }

    prevBtn.addEventListener('click', function () { stop(); go(idx - 1); });
    nextBtn.addEventListener('click', function () { stop(); go(idx + 1); });
    resetBtn.addEventListener('click', function () { stop(); go(0); });
    playBtn.addEventListener('click', function () { if (timer) stop(); else play(); });
    root.addEventListener('keydown', function (e) {
      if (e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
      if (e.key === 'ArrowRight') { stop(); go(idx + 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { stop(); go(idx - 1); e.preventDefault(); }
    });
    whenVisible(fig, function () {}, stop);
    go(0);
  }

  /* =====================================================================
   * 3. Register map: where each register's value goes
   * ===================================================================== */
  function buildRegMap(fig) {
    var BOX = {
      hw: ['하드웨어 인터럽트 프레임', '커널 스택 맨 위 5칸 · CPU가 push · pt_regs의 끝부분'],
      pt: ['pt_regs', '커널 스택 맨 위 168B · 엔트리 코드가 push'],
      itf: ['inactive_task_frame', '커널 스택 · __switch_to_asm이 push (56B)'],
      thr: ['task_struct.thread', 'sp, fsbase, gsbase, es/ds, pkru'],
      fpu: ['fpstate (XSAVE 영역)', 'task_struct.thread.fpu · 수백 B ~ 10KB 이상'],
      mm: ['mm_struct', '주소 공간 · pgd와 PCID → CR3'],
      no: ['저장하지 않음', '스위치 시점엔 버려도 되는 값']
    };
    var GROUPS = [
      ['제어', ['RIP', 'RSP', 'RFLAGS']],
      ['호출자 저장 (caller-saved)', ['RAX', 'RCX', 'RDX', 'RSI', 'RDI', 'R8', 'R9', 'R10', 'R11']],
      ['피호출자 저장 (callee-saved)', ['RBX', 'RBP', 'R12', 'R13', 'R14', 'R15']],
      ['세그먼트 · 베이스', ['CS', 'SS', 'FS.base', 'GS.base']],
      ['주소 공간', ['CR3']],
      ['FPU · SIMD', ['XMM/YMM/ZMM', 'x87 · MXCSR', 'PKRU']]
    ];
    var caller = { user: 'pt', kern: 'no', text: '사용자 값은 pt_regs에 저장된다. 커널 쪽 값은 저장하지 않는다. <code>schedule()</code>을 호출하는 순간 호출 규약상 이미 "망가져도 되는" 레지스터이기 때문이다.' };
    var callee = { user: 'pt', kern: 'itf', text: '사용자 값은 pt_regs에, 스위치 순간 커널 코드가 쓰던 값은 <code>__switch_to_asm</code>이 inactive_task_frame에 push한다. 같은 레지스터가 <b>두 번, 두 곳에</b> 저장되는 셈이다.' };
    var MAP = {
      RIP: { user: 'hw', kern: 'itf', text: '사용자 RIP는 CPU가 하드웨어 프레임에 push한다. 커널이 어디서 멈췄는지는 <code>call __switch_to_asm</code>이 push한 <b>복귀 주소</b>(inactive_task_frame.ret_addr)가 대신한다.' },
      RSP: { user: 'hw', kern: 'thr', text: '사용자 RSP는 하드웨어 프레임에 있다. 커널 스택의 꼭대기는 <code>task_struct.thread.sp</code> 하나에 적힌다. 이 포인터가 곧 "멈춘 태스크의 모든 것"으로 가는 입구다.' },
      RFLAGS: { user: 'hw', kern: 'no', text: '사용자 RFLAGS는 하드웨어 프레임에 있다. 64비트 <code>__switch_to_asm</code>은 RFLAGS를 따로 저장하지 않는다. 스위치는 항상 인터럽트가 꺼진 같은 상태에서 일어나기 때문이다.' },
      CS: { user: 'hw', kern: 'no', text: 'CS·SS는 하드웨어 프레임으로 저장·복원된다. <code>__switch_to()</code> 주석에도 "CS와 SS는 pt_regs로 처리되니 여기서 할 일이 없다"고 적혀 있다.' },
      SS: { user: 'hw', kern: 'no', text: 'CS·SS는 하드웨어 프레임으로 저장·복원된다. 64비트 모드에서 인터럽트로 권한이 바뀌면 SS는 널 셀렉터가 된다.' },
      'FS.base': { user: 'thr', kern: null, text: '스레드 로컬 저장소(TLS) 포인터다. glibc는 FS로 TLS를 찾는다. <code>save_fsgs()</code>가 thread.fsbase에 저장하고, <code>x86_fsgsbase_load()</code>가 다음 태스크의 값을 넣는다(FSGSBASE 명령 또는 MSR).' },
      'GS.base': { user: 'thr', kern: null, text: '사용자 GS.base는 thread.gsbase에 저장된다. 커널 모드에서 GS는 CPU별 데이터 영역을 가리키고, 진입·복귀 때 <code>swapgs</code>가 둘을 맞바꾼다.' },
      CR3: { user: 'mm', kern: null, text: 'CR3는 태스크가 아니라 <b>주소 공간(mm_struct)</b>에 속한다. 값을 저장하지 않고 다음 태스크의 <code>mm->pgd</code>와 PCID로 새로 만든다. 같은 프로세스의 스레드끼리는 mm이 같아 건드리지 않는다.' },
      'XMM/YMM/ZMM': { user: 'fpu', kern: null, text: '벡터 레지스터는 <code>XSAVE</code> 계열 명령으로 fpstate에 저장된다. AVX-512가 있으면 2.5KB를 넘고 AMX 타일까지 쓰면 10KB가 넘는다. 리눅스 5.2부터 복원은 사용자 모드로 돌아갈 때까지 미룬다.' },
      'x87 · MXCSR': { user: 'fpu', kern: null, text: 'x87 스택과 SSE 제어 레지스터 MXCSR도 XSAVE 영역에 함께 들어간다.' },
      PKRU: { user: 'thr', kern: null, text: '메모리 보호 키 권한 레지스터(PKRU)는 아키텍처상 XSAVE 구성 요소지만, 리눅스는 컨텍스트 스위치 때 XSAVE 영역을 거치지 않는다. <code>x86_pkru_load()</code>가 이전 값을 <code>thread.pkru</code>에 따로 저장하고 다음 태스크의 값을 바로 넣는다.' }
    };
    ['RAX', 'RCX', 'RDX', 'RSI', 'RDI', 'R8', 'R9', 'R10', 'R11'].forEach(function (r) { MAP[r] = caller; });
    ['RBX', 'RBP', 'R12', 'R13', 'R14', 'R15'].forEach(function (r) { MAP[r] = callee; });

    var root = h('div');
    root.innerHTML = '<div class="csv-head"><span class="csv-title">레지스터를 눌러 저장 위치 보기</span>' +
      '<span class="csv-legend"><span><i style="background:var(--a)"></i>사용자 모드 값</span><span><i style="background:var(--k)"></i>커널 모드 값</span></span></div>';
    var wrap = h('div', 'rm');
    var left = h('div');
    var chips = [];
    GROUPS.forEach(function (g) {
      var gr = h('div', 'rm-group', '<h5>' + esc(g[0]) + '</h5>');
      g[1].forEach(function (r) {
        var b = h('button', 'csv-chip', esc(r));
        b.type = 'button';
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', function () { pick(r); });
        gr.appendChild(b);
        chips.push([r, b]);
      });
      left.appendChild(gr);
    });
    var right = h('div', 'rm-boxes', '<h5>저장 위치</h5>');
    var boxEls = {};
    Object.keys(BOX).forEach(function (k) {
      var b = h('div', 'rm-box', '<b>' + esc(BOX[k][0]) + '</b><span>' + esc(BOX[k][1]) + '</span><em></em>');
      boxEls[k] = b;
      right.appendChild(b);
    });
    var detail = h('div', 'rm-detail');
    detail.setAttribute('aria-live', 'polite');
    wrap.appendChild(left);
    wrap.appendChild(right);
    wrap.appendChild(detail);
    root.appendChild(wrap);
    mount(fig, root);

    function pick(r) {
      var m = MAP[r];
      wrap.classList.add('has-pick');
      chips.forEach(function (c) { c[1].setAttribute('aria-pressed', String(c[0] === r)); });
      Object.keys(boxEls).forEach(function (k) {
        var b = boxEls[k];
        b.classList.remove('is-user', 'is-kern');
        b.querySelector('em').textContent = '';
      });
      if (m.user) { boxEls[m.user].classList.add('is-user'); boxEls[m.user].querySelector('em').textContent = m.kern === null ? '저장' : '사용자'; }
      if (m.kern) {
        boxEls[m.kern].classList.add('is-kern');
        var em = boxEls[m.kern].querySelector('em');
        em.textContent = m.kern === m.user ? '사용자 · 커널' : '커널';
      }
      detail.innerHTML = '<b class="csv-mono">' + esc(r) + '</b> — ' + m.text;
    }
    pick('RSP');
  }

  /* =====================================================================
   * 4. TLB and CR3: thread switch vs process switch
   * ===================================================================== */
  function buildTlb(fig) {
    var MODES = [
      ['thread', '같은 프로세스의 스레드로'],
      ['pcid', '다른 프로세스로 (PCID 있음)'],
      ['nopcid', '다른 프로세스로 (PCID 없음)']
    ];
    var root = h('div');
    root.innerHTML = '<div class="csv-head"><span class="csv-title">CR3와 TLB: 전환 뒤 A로 돌아왔을 때</span>' +
      '<span class="csv-legend"><span><i style="background:var(--a)"></i>A의 변환</span><span><i style="background:var(--b)"></i>B의 변환</span><span><i style="background:var(--k)"></i>커널(전역)</span></span></div>';
    var modeRow = h('div', 'csv-row');
    modeRow.style.marginBottom = '12px';
    var modeBtns = MODES.map(function (m) {
      var b = h('button', 'csv-btn', esc(m[1]));
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { setMode(m[0]); });
      modeRow.appendChild(b);
      return [m[0], b];
    });
    root.appendChild(modeRow);
    var top = h('div', 'tlb-top');
    var cr3 = h('div', 'tlb-cr3');
    var grid = h('div', 'tlb-grid');
    top.appendChild(cr3);
    top.appendChild(grid);
    root.appendChild(top);
    var msg = h('div', 'tlb-msg');
    msg.setAttribute('aria-live', 'polite');
    root.appendChild(msg);
    var ctr = h('div', 'csv-row');
    ctr.style.marginTop = '10px';
    var stepBtn = h('button', 'csv-btn is-primary', '');
    stepBtn.type = 'button';
    var againBtn = h('button', 'csv-btn', '처음부터');
    againBtn.type = 'button';
    ctr.appendChild(stepBtn);
    ctr.appendChild(againBtn);
    root.appendChild(ctr);
    mount(fig, root);

    var mode = 'pcid', phase = 0, slots = [], gen = 0, pending = 0;
    // Delayed redraws belong to one run; a reset or mode change cancels them.
    function later(fn) {
      var mine = gen;
      clearTimeout(pending);
      pending = setTimeout(function () { if (mine === gen) fn(); }, reduceMotion ? 0 : 550);
    }
    var A_PAGES = ['401000', '402000', '7ffd3000', '7ffd4000', '55c1a000', '55c1b000', '7f3a1000', '7f3a2000'];
    var B_PAGES = ['5566a000', '5566b000', '7ffc1000', '7f9b0000', '7f9b1000', '5566c000'];

    function initSlots() {
      slots = [{ own: 'g', va: '커널 코드', tag: 'G (전역)' }, { own: 'g', va: '커널 데이터', tag: 'G (전역)' }];
      A_PAGES.forEach(function (p) { slots.push({ own: 'a', va: p, tag: 'PCID 1' }); });
      while (slots.length < 12) slots.push(null);
    }

    function draw(fx) {
      fx = fx || {};
      grid.innerHTML = '';
      slots.forEach(function (sl, i) {
        var el = h('div', 'tlb-slot');
        if (sl) {
          el.classList.add('own-' + sl.own);
          el.innerHTML = '<b>' + esc(sl.va) + '</b>' + esc(sl.tag);
          if (sl.idle) el.classList.add('is-idle');
        } else {
          el.innerHTML = '빈 칸';
        }
        if (fx.fresh && fx.fresh.indexOf(i) >= 0) el.classList.add('is-new');
        if (fx.flushed && fx.flushed.indexOf(i) >= 0) el.classList.add('is-flushed');
        if (fx.hit && fx.hit.indexOf(i) >= 0) el.classList.add('is-hit');
        if (fx.miss && fx.miss.indexOf(i) >= 0) el.classList.add('is-miss');
        grid.appendChild(el);
      });
    }

    function setCr3(who, pcid, changed) {
      cr3.className = 'tlb-cr3 own-' + who + (changed ? ' is-changed' : '');
      cr3.innerHTML = '<span>CR3</span><b>' + (who === 'a' ? '0x10a2b6' : '0x11c4e7') + (pcid ? '00' + pcid : '000') + '</b>' +
        '<div class="tlb-who" style="color:var(--' + who + ')">' + (who === 'a' ? 'A' : 'B') + '의 페이지 테이블' + (pcid ? ' · PCID ' + pcid : '') + '</div>';
    }

    function reset() {
      gen++;
      clearTimeout(pending);
      phase = 0;
      initSlots();
      setCr3('a', mode === 'nopcid' ? 0 : 1, false);
      if (mode === 'nopcid') slots.forEach(function (s) { if (s && s.own === 'a') s.tag = '태그 없음'; });
      draw();
      stepBtn.textContent = 'B로 전환 →';
      msg.innerHTML = 'A가 실행 중이다. TLB에는 A가 자주 쓰는 주소 변환 8개와 커널의 전역(G) 변환 2개가 있다.';
    }

    function toB() {
      var fresh = [], flushed = [];
      if (mode === 'thread') {
        // Same mm: B (another thread) reuses A's translations, adds two of its own pages.
        [10, 11].forEach(function (i, k) { slots[i] = { own: 'a', va: ['55c1c000', '7ffd5000'][k], tag: 'PCID 1' }; fresh.push(i); });
        draw({ fresh: fresh, hit: [2, 3, 6, 7] });
        msg.innerHTML = '<b>CR3를 건드리지 않는다.</b> 같은 프로세스라 주소 공간(mm)이 같기 때문이다. 다른 스레드도 같은 코드·힙을 쓰므로 기존 변환을 그대로 맞힌다(초록 테두리).';
        return;
      }
      if (mode === 'pcid') {
        setCr3('b', 2, true);
        slots.forEach(function (s) { if (s && s.own === 'a') s.idle = true; });
        var order = [10, 11, 8, 9, 4, 5];   // two empty slots, then A's least recently used
        B_PAGES.forEach(function (p, k) { slots[order[k]] = { own: 'b', va: p, tag: 'PCID 2' }; fresh.push(order[k]); });
        draw({ fresh: fresh });
        msg.innerHTML = 'CR3에 B의 페이지 테이블과 <b>PCID 2</b>를 쓴다. A의 변환(PCID 1)은 지우지 않고 <b>잠시 안 쓰일 뿐</b>이다(그 사이 A의 주소 공간에 무효화가 없었다면). B가 미스를 내며 채운 6개가 빈 칸과 A의 오래된 칸 몇 개를 밀어냈다.';
        return;
      }
      setCr3('b', 0, true);
      slots.forEach(function (s, i) { if (s && s.own === 'a') flushed.push(i); });
      draw({ flushed: flushed });
      later(function () {
        slots = slots.map(function (s) { return s && s.own === 'g' ? s : null; });
        B_PAGES.forEach(function (p, k) { slots[2 + k] = { own: 'b', va: p, tag: '태그 없음' }; fresh.push(2 + k); });
        draw({ fresh: fresh });
      });
      msg.innerHTML = 'PCID가 없으면 CR3에 쓰는 순간 <b>전역(G)이 아닌 변환이 전부 지워진다.</b> 커널 영역은 G 비트 덕분에 살아남는다. B는 빈 TLB에서 미스를 내며 다시 채운다.';
    }

    function backToA() {
      var hit = [], miss = [], fresh = [];
      if (mode === 'thread') {
        slots.forEach(function (s, i) { if (s && s.own === 'a') hit.push(i); });
        draw({ hit: hit.slice(0, 8) });
        msg.innerHTML = '<span class="tlb-score hit">히트 8</span><span class="tlb-score miss">미스 0</span>A로 돌아와도 바뀐 게 없다. 스레드 전환이 프로세스 전환보다 싼 이유 중 하나다.';
        return;
      }
      if (mode === 'pcid') {
        setCr3('a', 1, true);
        slots.forEach(function (s) { if (s) s.idle = false; });
        var have = {};
        slots.forEach(function (s, i) { if (s && s.own === 'a') { hit.push(i); have[s.va] = true; } });
        var lost = A_PAGES.filter(function (p) { return !have[p]; });
        // Each miss walks the page table and takes the place of one of B's entries.
        var bSlots = [];
        slots.forEach(function (s, i) { if (s && s.own === 'b') bSlots.push(i); });
        lost.forEach(function (p, k) {
          var i = bSlots[k];
          slots[i] = { own: 'a', va: p, tag: 'PCID 1' };
          miss.push(i);
        });
        draw({ hit: hit, miss: miss, fresh: miss });
        msg.innerHTML = '<span class="tlb-score hit">히트 ' + hit.length + '</span><span class="tlb-score miss">미스 ' + lost.length + '</span>CR3를 PCID 1로 되돌리면 남아 있던 A의 변환을 바로 다시 쓴다. B에게 밀려났던 ' + lost.length + '개만 페이지 워크로 다시 찾는다. 이때 B의 변환이 일부 밀려나지만 지워진 것은 아니다.';
        return;
      }
      setCr3('a', 0, true);
      var flushed = [];
      slots.forEach(function (s, i) { if (s && s.own === 'b') flushed.push(i); });
      draw({ flushed: flushed });
      later(function () {
        slots = slots.map(function (s) { return s && s.own === 'g' ? s : null; });
        A_PAGES.forEach(function (p, k) { slots[2 + k] = { own: 'a', va: p, tag: '태그 없음' }; miss.push(2 + k); fresh.push(2 + k); });
        draw({ fresh: fresh, miss: miss });
      });
      msg.innerHTML = '<span class="tlb-score hit">히트 0</span><span class="tlb-score miss">미스 8</span>돌아오는 길에 또 전부 지워졌다. A는 자주 쓰던 주소 8개를 <b>페이지 테이블을 4단계씩 걸어 내려가며</b> 다시 찾아야 한다.';
    }

    function setMode(m) {
      mode = m;
      modeBtns.forEach(function (b) { b[1].setAttribute('aria-pressed', String(b[0] === m)); });
      reset();
    }

    stepBtn.addEventListener('click', function () {
      if (phase === 0) { phase = 1; toB(); stepBtn.textContent = '다시 A로 ←'; }
      else if (phase === 1) { phase = 2; backToA(); stepBtn.textContent = '다시 해 보기'; }
      else reset();
    });
    againBtn.addEventListener('click', reset);
    setMode('pcid');
  }

  /* =====================================================================
   * 5. Charts from measurements on the author's machine
   * ===================================================================== */
  function tooltip(plot) {
    var tip = h('div', 'ch-tip');
    plot.appendChild(tip);
    return {
      show: function (html, x, y) {
        tip.innerHTML = html;
        tip.classList.add('is-on');
        var pw = plot.clientWidth, tw = tip.offsetWidth;
        tip.style.left = Math.max(0, Math.min(pw - tw, x - tw / 2)) + 'px';
        tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + 'px';
      },
      hide: function () { tip.classList.remove('is-on'); }
    };
  }

  function hover(el, plot, tip, html, label) {
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label);
    function at(e) {
      var r = plot.getBoundingClientRect(), b = el.getBoundingClientRect();
      tip.show(html, (e && e.clientX ? e.clientX : b.left + b.width / 2) - r.left, b.top - r.top);
    }
    el.addEventListener('mouseenter', at);
    el.addEventListener('mousemove', at);
    el.addEventListener('mouseleave', tip.hide);
    el.addEventListener('focus', function () { at(null); });
    el.addEventListener('blur', tip.hide);
    el.tabIndex = 0;
  }

  function buildCostChart(fig) {
    var rows = [
      ['같은 스레드에서 write+read', '전환 없음', 1132, 0],
      ['스레드 ↔ 스레드', '한 번 건너갈 때', 1132, 2545 - 1132],
      ['프로세스 ↔ 프로세스', '한 번 건너갈 때', 1132, 2544 - 1132]
    ];
    var max = 4000;
    var root = h('div');
    root.innerHTML = '<div class="csv-head"><span class="csv-title">파이프 핑퐁 한 번 이동에 걸린 시간</span>' +
      '<span class="csv-legend ch-legend"><span><i style="background:var(--base)"></i>파이프 write+read</span><span><i style="background:var(--cost)"></i>전환 때문에 더 든 시간</span></span></div>';
    var plot = h('div', 'ch-plot');
    var tip = tooltip(plot);
    rows.forEach(function (r) {
      var row = h('div', 'ch-row');
      row.appendChild(h('div', 'ch-label', esc(r[0]) + '<small>' + esc(r[1]) + '</small>'));
      var track = h('div', 'ch-track');
      for (var g = 0; g <= max; g += 1000) {
        var gl = h('div', 'ch-grid');
        gl.style.left = (g / max * 100) + '%';
        track.appendChild(gl);
      }
      var bar = h('div', 'ch-bar');
      bar.style.left = '0';
      bar.style.width = ((r[2] + r[3]) / max * 100) + '%';
      var base = h('div', 'ch-seg base');
      base.style.flex = r[2] + ' 0 0';
      bar.appendChild(base);
      hover(base, plot, tip, '<b>파이프 write+read</b><br>' + (r[2] / 1000).toFixed(2) + 'µs',
        r[0] + ': 파이프 write+read ' + (r[2] / 1000).toFixed(2) + '마이크로초');
      if (r[3]) {
        var cost = h('div', 'ch-seg cost');
        cost.style.flex = r[3] + ' 0 0';
        bar.appendChild(cost);
        hover(cost, plot, tip, '<b>전환 추가 비용</b><br>+' + (r[3] / 1000).toFixed(2) + 'µs<br>합계 ' + ((r[2] + r[3]) / 1000).toFixed(2) + 'µs',
          r[0] + ': 전환 추가 비용 ' + (r[3] / 1000).toFixed(2) + '마이크로초, 합계 ' + ((r[2] + r[3]) / 1000).toFixed(2) + '마이크로초');
      }
      track.appendChild(bar);
      var val = h('div', 'ch-val', ((r[2] + r[3]) / 1000).toFixed(2) + 'µs' + (r[3] ? ' (+' + (r[3] / 1000).toFixed(2) + ')' : ''));
      val.style.left = ((r[2] + r[3]) / max * 100) + '%';
      track.appendChild(val);
      row.appendChild(track);
      plot.appendChild(row);
    });
    var axis = h('div', 'ch-axis');
    for (var t = 0; t <= max; t += 1000) {
      var s = h('span', null, (t / 1000) + 'µs');
      s.style.left = (t / max * 100) + '%';
      axis.appendChild(s);
    }
    plot.appendChild(axis);
    root.appendChild(plot);
    mount(fig, root);
  }

  function buildIndirectChart(fig) {
    var rows = [
      ['16KB', '둘 다 L1/L2에', 133.8, 117.5, 2754],
      ['64KB', '', 361.5, 713, 3577],
      ['256KB', '합 512KB > L2(256KB)', 1690, 4736, 8929],
      ['1MB', '원래부터 L3에서 읽음', 703, 23653, 26858],
      ['2MB', '합 4MB, TLB 압박', 7975, 47533, 58011],
      ['4MB', '합 8MB > L3(6MB)', 122168, 105705, 230375]
    ];
    var lo = Math.log10(100), hi = Math.log10(200000);
    function x(v) { return (Math.log10(v) - lo) / (hi - lo) * 100; }
    var root = h('div');
    root.innerHTML = '<div class="csv-head"><span class="csv-title">작업 세트 크기별, 전환 한 번에 더 든 시간 (로그 눈금)</span>' +
      '<span class="csv-legend"><span><i style="border:2px dashed var(--k)"></i>직접 비용 1.41µs</span></span></div>';
    var plot = h('div', 'ch-plot');
    plot.style.marginTop = '22px';
    var tip = tooltip(plot);
    rows.forEach(function (r, i) {
      var row = h('div', 'ch-row');
      row.appendChild(h('div', 'ch-label', '태스크마다 ' + esc(r[0]) + (r[1] ? '<small>' + esc(r[1]) + '</small>' : '')));
      var track = h('div', 'ch-track');
      [100, 1000, 10000, 100000].forEach(function (g) {
        var gl = h('div', 'ch-grid');
        gl.style.left = x(g) + '%';
        track.appendChild(gl);
      });
      var ref = h('div', 'ch-ref');
      ref.style.left = x(1413) + '%';
      if (i === 0) ref.appendChild(h('span', null, '직접 비용'));
      track.appendChild(ref);
      var stem = h('div', 'ch-stem');
      stem.style.left = '0';
      stem.style.width = x(r[2]) + '%';
      track.appendChild(stem);
      var dot = h('div', 'ch-dot');
      dot.style.left = x(r[2]) + '%';
      track.appendChild(dot);
      var val = h('div', 'ch-val', fmt(r[2]));
      val.style.left = 'calc(' + x(r[2]) + '% + 6px)';
      if (x(r[2]) > 80) { val.style.left = 'auto'; val.style.right = 'calc(' + (100 - x(r[2])) + '% + 10px)'; val.style.paddingLeft = '0'; }
      track.appendChild(val);
      var hit = h('div', 'ch-hit');
      hit.style.left = Math.max(0, x(r[2]) - 6) + '%';
      hit.style.width = '12%';
      track.appendChild(hit);
      hover(hit, plot, tip, '<b>태스크마다 ' + r[0] + '</b><br>추가 비용 ' + fmt(r[2]) + '<br>혼자 돌 때 한 바퀴 ' + fmt(r[3]) +
        '<br>번갈아 돌 때 한 번 이동 ' + fmt(r[4]) + '<br>≈ 직접 비용의 ' + (r[2] / 1413).toFixed(1) + '배',
        '태스크마다 ' + r[0] + ': 전환 한 번에 ' + fmt(r[2]) + ' 추가, 직접 비용의 ' + (r[2] / 1413).toFixed(1) + '배');
      row.appendChild(track);
      plot.appendChild(row);
    });
    var axis = h('div', 'ch-axis');
    [[100, '100ns'], [1000, '1µs'], [10000, '10µs'], [100000, '100µs']].forEach(function (g) {
      var s = h('span', null, g[1]);
      s.style.left = x(g[0]) + '%';
      axis.appendChild(s);
    });
    plot.appendChild(axis);
    root.appendChild(plot);
    mount(fig, root);

    function fmt(ns) {
      return ns >= 1000 ? (ns / 1000).toFixed(ns >= 10000 ? 0 : 1) + 'µs' : Math.round(ns) + 'ns';
    }
  }

  var BUILDERS = {
    timeline: buildTimeline,
    stepper: buildStepper,
    regmap: buildRegMap,
    tlb: buildTlb,
    cost: buildCostChart,
    indirect: buildIndirectChart
  };

  function init() {
    document.querySelectorAll('figure.csv[data-viz]').forEach(function (fig) {
      var fn = BUILDERS[fig.getAttribute('data-viz')];
      if (!fn) return;
      try { fn(fig); } catch (err) { if (window.console) console.error('cs.js', err); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
