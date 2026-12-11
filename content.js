(function () {
  'use strict';

  //---------- 1. Hide HN's native comments ----------
  function hideHNNativeComments() {
    document.querySelector('table.comment-tree').style.display = 'none';
  }

  // ---------- 2. Walk HN's DOM to funnel comments into the 'rows' object -----------
  function buildRowsFromHN() {
    const rows = {}; // depth -> { thingid -> {parent, text} }
    const indentToMostRecentIdAtThatIndent = {};

    const trs = document.querySelectorAll('table.comment-tree > tbody > tr')

    for (let tr of trs) {
      // Add letter to end of ids so JS doesn't internally convert them into numbers to compute their order as keys
      // within the rows object
      const id = tr.getAttribute('id') + 's';
      const indent = tr.querySelector('td.ind').getAttribute('indent');

      let parentId;
      if (indent === '0'){
        parentId = null;
      }
      else {
        const parentIndent = String(indent - 1);
        parentId = indentToMostRecentIdAtThatIndent[parentIndent];
      }

      const votelinks = tr.querySelector('td.votelinks').innerHTML; 
      const user = tr.querySelector('span.comhead > a').outerHTML;
      const _age = tr.querySelector('span.comhead > span.age');
	  const age = _age.innerHTML;
	  const unvote = _age.nextElementSibling.outerHTML;
	  const _text = tr.querySelector('div.commtext');
      const text = _text.outerHTML;
      const reply = _text.nextElementSibling.outerHTML;
      
      indentToMostRecentIdAtThatIndent[indent] = id;

      if (!rows[indent]) {
        rows[indent] = {};
      }
      rows[indent][id] = {
        parent: parentId,
        text: `<div class="node-head">${votelinks}<span>${user} | ${age}${unvote}</span></div>${text}${reply}`
      }
    }

    return rows;
  }

  // ---------- 3. Mount the container and hand off to the flow chart engine ----------
  function appendFlowchartHN(el) {
    const tree = document.querySelector('table.comment-tree');
    tree.before(el);
  }

  function injectFlowChart(rows, appendFunction) {
    window.FLOWCHART_ROWS = rows;

    const container = document.createElement('div');
    container.id = 'flowchart-root';
    container.innerHTML = `
      <div class="chart-wrapper" id="wrapper">
        <svg class="lines" id="lines"></svg>
        <div class="hint">drag horizontally to scroll rows · click a nonmoving node to see its children · double-click to see its parent · triple-click to expand it &amp; highlight its text</div>
        <div id="rows"></div>
      </div>

      <div class="expand-overlay" id="expandOverlay">
        <div class="expand-content" id="expandContent"></div>
      </div>
    `;
    appendFunction(container);

    // (the flow chart engine's <script> block from flowchart-multirow.html,
    // unchanged — it reads window.FLOWCHART_ROWS, which is already set
    // above, and renders into whatever container markup it expects.)
    //
    // The engine's <style> block goes in style.css instead, loaded
    // automatically by the manifest — see the placeholder there.
    // ---------- CONFIG ----------
    const FADE_ZONE = 120;       // px over which a node/line fades at a row's visible edge
    const NODE_WRAP_CHARS = 50;  // line-wrap width for every node, in characters (uses the `ch` unit)
    document.documentElement.style.setProperty('--node-wrap', NODE_WRAP_CHARS + 'ch');

// ---------- DERIVE WORKING STRUCTURES FROM `rows` ----------
// rowList[i] = array of node objects for the i-th row in sorted order:
//   { id, parentId, html, rowIndex, el }
    const rowNumbersSorted = Object.keys(rows).map(Number).sort((a, b) => a - b);

    const rowList = rowNumbersSorted.map((rowNum, rowIndex) =>
        Object.entries(rows[rowNum]).map(([thingid, data]) => ({
          id: String(thingid),
          parentId: (data.parent === null || data.parent === undefined) ? null : String(data.parent),
          html: data.text,
          rowIndex,
          el: null
        }))
    );

// flat lookup by id, and parentId -> children[] lookup
    const nodeById = new Map();
    const childrenByParentId = new Map();
    rowList.forEach(row => row.forEach(n => {
      nodeById.set(n.id, n);
      if (n.parentId !== null) {
        if (!childrenByParentId.has(n.parentId)) childrenByParentId.set(n.parentId, []);
        childrenByParentId.get(n.parentId).push(n);
      }
    }));

// ---------- RENDER DOM ----------
    const rowsContainer = container.querySelector('#rows');
    const svg = container.querySelector('#lines');
    const wrapper = container.querySelector('#wrapper');

    const rowState = []; // { viewport, track, offsetX, minOffset, isRoot }
    const elToNode = new Map();

    rowList.forEach((row, r) => {
      const isRoot = r === 0;

      const block = document.createElement('div');
      block.className = 'row-block';

      const viewport = document.createElement('div');
      viewport.className = 'viewport';
      const track = document.createElement('div');
      track.className = 'track';
      viewport.appendChild(track);
      block.appendChild(viewport);
      rowsContainer.appendChild(block);

      row.forEach(node => {
        const el = document.createElement('div');
        const hasChildren = childrenByParentId.has(node.id);
        el.className = 'bubble child-bubble ' + (isRoot ? 'root' : 'child') + (hasChildren ? ' has-children' : '');
        el.innerHTML = node.html;
        track.appendChild(el);
        node.el = el;
        elToNode.set(el, node);
      });

      rowState.push({ viewport, track, offsetX: 0, minOffset: 0, isRoot, rowIndex: r });
    });

// one SVG path per non-root node (edge to its parent)
    const edgeNodes = [];
    rowList.forEach((row, r) => {
      if (r === 0) return;
      row.forEach(node => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('stroke', 'var(--line, #6b7280)');
        path.setAttribute('stroke-width', '1.5');
        path.setAttribute('fill', 'none');
        svg.appendChild(path);
        edgeNodes.push({ node, path });
      });
    });

// ---------- LAYOUT / SCROLL MATH ----------
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    function computeBounds(state) {
      const trackWidth = state.track.scrollWidth;
      const viewportWidth = state.viewport.clientWidth;
      state.minOffset = Math.min(0, viewportWidth - trackWidth);
    }

    function applyOffset(state) {
      state.offsetX = clamp(state.offsetX, state.minOffset, 0);
      state.track.style.transform = `translateX(${state.offsetX}px)`;
      updateAll();
    }

    function stopAnimation(state) {
      if (state.animFrame) {
        cancelAnimationFrame(state.animFrame);
        state.animFrame = null;
      }
    }

// Smoothly tween a row's offset to a target value (used by click-to-focus).
    function animateOffsetTo(state, target, duration = 380) {
      stopAnimation(state);
      target = clamp(target, state.minOffset, 0);
      const start = state.offsetX;
      const delta = target - start;
      if (Math.abs(delta) < 0.5) return;
      const startTime = performance.now();
      const easeOutCubic = t => 1 - Math.pow(1 - t, 3);

      function step(now) {
        const t = clamp((now - startTime) / duration, 0, 1);
        state.offsetX = start + delta * easeOutCubic(t);
        applyOffset(state);
        if (t < 1) {
          state.animFrame = requestAnimationFrame(step);
        } else {
          state.animFrame = null;
        }
      }
      state.animFrame = requestAnimationFrame(step);
    }

// Momentum: after a fast drag release, keep coasting and decelerate.
    const FRICTION = 0.94;           // multiplier applied to velocity each frame (lower = stops sooner)
    const MIN_VELOCITY = 0.02;       // px/ms below which momentum stops
    const MAX_VELOCITY = 3.5;        // px/ms cap so a huge flick doesn't fly off forever

    function startMomentum(state, initialVelocity) {
      stopAnimation(state);
      let velocity = clamp(initialVelocity, -MAX_VELOCITY, MAX_VELOCITY);
      let lastTime = performance.now();

      function step(now) {
        const dt = now - lastTime;
        lastTime = now;

        state.offsetX += velocity * dt;

        // hitting a bound kills momentum instead of overshooting
        if (state.offsetX > 0 || state.offsetX < state.minOffset) {
          applyOffset(state);
          state.animFrame = null;
          return;
        }
        applyOffset(state);

        velocity *= Math.pow(FRICTION, dt / 16.67); // normalize decay to ~60fps frames
        if (Math.abs(velocity) < MIN_VELOCITY) {
          state.animFrame = null;
          return;
        }
        state.animFrame = requestAnimationFrame(step);
      }
      state.animFrame = requestAnimationFrame(step);
    }

// per-node fade opacity based on its own row's viewport edges
    function computeNodeOpacities() {
      const wrapperRect = wrapper.getBoundingClientRect();
      rowList.forEach((row, r) => {
        const state = rowState[r];
        const viewportRect = state.viewport.getBoundingClientRect();
        const viewLeft = viewportRect.left - wrapperRect.left;
        const viewRight = viewportRect.right - wrapperRect.left;

        // at an extreme, there's no more content to scroll in from that side,
        // so nodes near that edge shouldn't fade — they can never reach full
        // opacity by scrolling further, since there's nowhere further to go.
        const atLeftExtreme = state.offsetX >= -0.5;
        const atRightExtreme = state.offsetX <= state.minOffset + 0.5;

        row.forEach(node => {
          const rect = node.el.getBoundingClientRect();
          const centerX = rect.left + rect.width / 2 - wrapperRect.left;
          const distFromLeft = atLeftExtreme ? Infinity : centerX - viewLeft;
          const distFromRight = atRightExtreme ? Infinity : viewRight - centerX;
          const edgeDist = Math.min(distFromLeft, distFromRight);

          let opacity = clamp(edgeDist / FADE_ZONE, 0, 1);
          if (rect.right < viewportRect.left || rect.left > viewportRect.right) {
            opacity = 0;
          }
          node._opacity = opacity;
          node.el.style.opacity = Math.max(opacity, 0.12);
        });
      });
    }

    function updateLines() {
      const wrapperRect = wrapper.getBoundingClientRect();

      edgeNodes.forEach(({ node, path }) => {
        const parent = nodeById.get(node.parentId);
        const childRect = node.el.getBoundingClientRect();
        const parentRect = parent.el.getBoundingClientRect();

        const childX = childRect.left + childRect.width / 2 - wrapperRect.left;
        const childY = childRect.top - wrapperRect.top;
        const parentX = parentRect.left + parentRect.width / 2 - wrapperRect.left;
        const parentY = parentRect.bottom - wrapperRect.top;

        const midY = parentY + (childY - parentY) * 0.5;
        path.setAttribute(
            'd',
            `M ${parentX} ${parentY} C ${parentX} ${midY}, ${childX} ${midY}, ${childX} ${childY}`
        );

        // line is only as visible as the dimmer of its two endpoints
        path.style.opacity = Math.min(parent._opacity ?? 1, node._opacity ?? 1);
      });
    }

    function updateAll() {
      computeNodeOpacities();
      updateLines();
    }

// ---------- TRIPLE-CLICK TO EXPAND (select/copy text) ----------
    const expandOverlay = container.querySelector('#expandOverlay');
    const expandContent = container.querySelector('#expandContent');
    let currentExpandedNode = null;

    function expandNode(node) {
      currentExpandedNode = node;
      expandContent.innerHTML = node.html;
      expandContent.classList.toggle('root-style', node.rowIndex === 0);
      expandOverlay.classList.add('visible');
    }

    function collapseExpand() {
      currentExpandedNode = null;
      expandOverlay.classList.remove('visible');
    }

// clicking the dimmed backdrop (not the content itself) closes it
    expandOverlay.addEventListener('mousedown', e => {
      if (e.target === expandOverlay) collapseExpand();
    });
    expandContent.addEventListener('mousedown', e => e.stopPropagation());

// Bring a node's children into view, centered in the next row's viewport.
    function focusOnChildren(node) {
      const children = childrenByParentId.get(node.id);
      if (!children || children.length === 0) return;

      const childState = rowState[node.rowIndex + 1];
      if (!childState) return;

      const first = children[0].el;
      const last = children[children.length - 1].el;

      // offsetLeft/offsetWidth are layout values within the track, unaffected by
      // the track's current translateX, so they give us a stable target.
      const groupLeft = first.offsetLeft;
      const groupRight = last.offsetLeft + last.offsetWidth;
      const groupCenter = (groupLeft + groupRight) / 2;

      const viewportWidth = childState.viewport.clientWidth;
      // if the whole group fits, center it; if it's wider than the viewport,
      // start at the first child so the first ones aren't cut off on the left
      const targetOffset = (groupRight - groupLeft <= viewportWidth)
          ? viewportWidth / 2 - groupCenter
          : -groupLeft + 10;

      animateOffsetTo(childState, targetOffset);

      children.forEach(c => c.el.classList.add('focused'));
      setTimeout(() => children.forEach(c => c.el.classList.remove('focused')), 500);
    }

// Bring a node's parent into view, centered in the previous row's viewport.
    function focusOnParent(node) {
      const parent = node.parentId !== null ? nodeById.get(node.parentId) : null;
      if (!parent) return;

      const parentState = rowState[parent.rowIndex];
      if (!parentState) return;

      const parentCenter = parent.el.offsetLeft + parent.el.offsetWidth / 2;
      const targetOffset = parentState.viewport.clientWidth / 2 - parentCenter;

      animateOffsetTo(parentState, targetOffset);

      parent.el.classList.add('focused');
      setTimeout(() => parent.el.classList.remove('focused'), 500);
    }
	
// ---------- FIND-IN-PAGE (Ctrl+F) SUPPORT ----------
// Rows move via transform, so the browser can't scroll them by itself. When it tries
// (it nudges the viewport's native scrollLeft), convert that into our own offset.
    rowState.forEach(state => {
      state.viewport.addEventListener('scroll', () => {
        const sl = state.viewport.scrollLeft;
        if (sl === 0) return;
        state.viewport.scrollLeft = 0;
        stopAnimation(state);
        state.offsetX -= sl;
        applyOffset(state);
      });
    });

// Also, when the selection (the current find match) lands inside a node that isn't
// fully in view, slide that node's row so the node is centered.
    document.addEventListener('selectionchange', () => {
      const sel = document.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      let n = sel.anchorNode;
      const el = n && (n.nodeType === 1 ? n : n.parentElement);
      const bubble = el && el.closest && el.closest('.child-bubble');
      const node = bubble && elToNode.get(bubble);
      if (!node) return;
      const state = rowState[node.rowIndex];
      const vr = state.viewport.getBoundingClientRect();
      const br = bubble.getBoundingClientRect();
      if (br.left >= vr.left && br.right <= vr.right) return;
      const center = bubble.offsetLeft + bubble.offsetWidth / 2;
      animateOffsetTo(state, state.viewport.clientWidth / 2 - center, 200);
    });

// ---------- MULTI-CLICK DISPATCH ----------
// 1 click -> children into view, 2 clicks -> parent into view, 3 clicks -> expand.
// Only ONE of these runs per gesture. After each click we wait MULTI_CLICK_WINDOW
// for another click on the same node: if none arrives, the action for the clicks
// counted so far runs; if one does, the count goes up and the wait restarts.
// A third click runs the expand immediately, since nothing comes after it.
    const MULTI_CLICK_WINDOW = 350;   // ms to wait for another click before committing (single-click action is delayed by this much)
    let clickCount = 0;
    let clickNode = null;
    let clickTimer = null;

    function runClickAction(node, count) {
      if (count === 1) focusOnChildren(node);
      else if (count === 2) focusOnParent(node);
      else expandNode(node);
    }

    function resetClickState() {
      clearTimeout(clickTimer);
      clickTimer = null;
      clickCount = 0;
      clickNode = null;
    }

    function handleNodeClick(node) {
      const wasPending = clickTimer !== null;
      clearTimeout(clickTimer);   // whatever was pending is superseded below
      clickTimer = null;

      if (wasPending && clickNode === node) {
        // continuing a multi-click on the same node
        clickCount++;
      } else {
        // clicked a different node while another click was still pending:
        // commit the pending one now so it isn't lost, then start fresh
        if (wasPending) runClickAction(clickNode, clickCount);
        clickCount = 1;
        clickNode = node;
      }

      if (clickCount >= 3) {
        resetClickState();
        runClickAction(node, 3);
        return;
      }

      clickTimer = setTimeout(() => {
        const n = clickNode, c = clickCount;
        resetClickState();
        runClickAction(n, c);
      }, MULTI_CLICK_WINDOW);
    }

// ---------- DRAG HANDLING (per row, independent, with momentum + click detection) ----------
    const CLICK_MOVE_THRESHOLD = 6;   // px of total movement below which a release counts as a "click"
    const RELEASE_IDLE_MS = 80;       // if the pointer hasn't moved for this long before release, no momentum

    function attachDrag(state) {
      let isDragging = false;
      let dragStartX = 0;
      let offsetAtDragStart = 0;
      let totalMovement = 0;
      let downTarget = null;
      let wasAtRestOnGrab = true;

      // recent (time, x) samples used to compute release velocity
      let lastX = 0;
      let lastT = 0;
      let velocity = 0; // px/ms, smoothed

      function collapseIfThisRowExpanded() {
        if (currentExpandedNode && currentExpandedNode.rowIndex === state.rowIndex) {
          collapseExpand();
        }
      }

      function down(x, target) {
        wasAtRestOnGrab = !state.animFrame; // moving (coasting or tweening) means "not at rest"
        stopAnimation(state); // grabbing mid-coast or mid-tween stops it immediately
        collapseIfThisRowExpanded();
        isDragging = true;
        dragStartX = x;
        offsetAtDragStart = state.offsetX;
        totalMovement = 0;
        downTarget = target;
        lastX = x;
        lastT = performance.now();
        velocity = 0;
        state.viewport.classList.add('dragging');
      }

      function move(x) {
        if (!isDragging) return;
        const now = performance.now();
        const dt = Math.max(now - lastT, 1);
        const instVelocity = (x - lastX) / dt;
        // light smoothing so one jumpy sample doesn't dominate the flick speed
        velocity = velocity * 0.7 + instVelocity * 0.3;

        totalMovement += Math.abs(x - lastX);
        state.offsetX = offsetAtDragStart + (x - dragStartX);
        applyOffset(state);

        lastX = x;
        lastT = now;
      }

      function up() {
        if (!isDragging) return;
        isDragging = false;
        state.viewport.classList.remove('dragging');

        if (totalMovement < CLICK_MOVE_THRESHOLD) {
          // only treat as a tap-to-navigate if the row was already at rest when grabbed —
          // grabbing a coasting/tweening row to stop it should never also trigger navigation
          if (wasAtRestOnGrab) {
            const nodeEl = downTarget && downTarget.closest ? downTarget.closest('.bubble') : null;
            const node = nodeEl ? elToNode.get(nodeEl) : null;
            if (node) handleNodeClick(node);
          }
          return;
        }

        // `velocity` is only updated when mouse/touch move events arrive, so if the
        // pointer stopped before release it still holds the last speed from while it
        // was moving. If no move event has arrived recently, the pointer is at rest
        // and there's no momentum to hand off.
        if (performance.now() - lastT > RELEASE_IDLE_MS) velocity = 0;

        // px/ms velocity, only meaningful if the pointer was still moving near release
        if (Math.abs(velocity) > 0.02) {
          startMomentum(state, velocity);
        }
      }

      // A press that starts on a vote/unvote link is a click on that link: don't start a
      // drag, don't treat it as a click on the node, and don't preventDefault, so the
      // link's own click handler runs normally.
      const startsOnVoteLink = t => !!(t && t.closest && t.closest('a.clicky'));

      state.viewport.addEventListener('mousedown', e => {
        if (startsOnVoteLink(e.target)) return;
        down(e.clientX, e.target);
        e.preventDefault();
      });
      window.addEventListener('mousemove', e => move(e.clientX));
      window.addEventListener('mouseup', up);

      state.viewport.addEventListener('touchstart', e => {
        if (startsOnVoteLink(e.target)) return;
        down(e.touches[0].clientX, e.target);
      }, { passive: true });
      window.addEventListener('touchmove', e => move(e.touches[0].clientX), { passive: true });
      window.addEventListener('touchend', up);
    }

    rowState.forEach(attachDrag);

    // Recompute scroll bounds whenever a row's visible width or its content width
    // changes for ANY reason (fonts loading, page layout shifting, window resize),
    // not just on window resize, so the last node can always be scrolled fully in.
    const boundsObserver = new ResizeObserver(() => {
      rowState.forEach(state => {
        computeBounds(state);
        applyOffset(state);   // re-clamp current position to the new bounds
      });
    });
    rowState.forEach(state => {
      boundsObserver.observe(state.viewport);
      boundsObserver.observe(state.track);
      state.track.childNodes.forEach(n => boundsObserver.observe(n));
    });
    window.addEventListener('resize', () => {
      rowState.forEach(computeBounds);
      updateAll();
    });

// ---------- INIT ----------
    rowState.forEach(computeBounds);
    updateAll();
  }

  // ---------- Run ----------
  function main() {
    let rows;
    let appendFunction;

    if (location.hostname === 'news.ycombinator.com') {
      hideHNNativeComments();
      rows = buildRowsFromHN();
      appendFunction = appendFlowchartHN;
    }

    injectFlowChart(rows, appendFunction);
  }

  main();
})();
