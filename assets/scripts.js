$(function () {
  $('[data-toggle="tooltip"]').tooltip();
});

(function () {
  'use strict';

  // Code blocks: window dots, language label and a copy button.
  function initCodeBlocks() {
    var blocks = document.querySelectorAll('.post-content div.highlighter-rouge');
    var canCopy = !!(navigator.clipboard && window.isSecureContext);

    Array.prototype.forEach.call(blocks, function (block) {
      var match = block.className.match(/language-(\S+)/);
      var lang = match && match[1] !== 'plaintext' ? match[1] : '';

      var head = document.createElement('div');
      head.className = 'code-head';

      var left = document.createElement('span');
      left.className = 'code-head__left';
      var dots = document.createElement('span');
      dots.className = 'code-dots';
      dots.setAttribute('aria-hidden', 'true');
      dots.appendChild(document.createElement('span'));
      dots.appendChild(document.createElement('span'));
      dots.appendChild(document.createElement('span'));
      left.appendChild(dots);
      var label = document.createElement('span');
      label.className = 'code-lang';
      label.textContent = lang;
      left.appendChild(label);
      head.appendChild(left);

      if (canCopy) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'code-copy';
        button.textContent = 'Copy';
        button.addEventListener('click', function () {
          var code = block.querySelector('pre code') || block.querySelector('pre');
          if (!code) return;
          navigator.clipboard.writeText(code.textContent.replace(/\n$/, '')).then(function () {
            button.textContent = 'Copied!';
            button.classList.add('is-copied');
            setTimeout(function () {
              button.textContent = 'Copy';
              button.classList.remove('is-copied');
            }, 1600);
          }, function () {
            button.textContent = 'Failed';
          });
        });
        head.appendChild(button);
      }

      block.insertBefore(head, block.firstChild);
    });
  }

  // Reading progress bar on post pages.
  function initReadingProgress() {
    var bar = document.querySelector('.reading-progress span');
    if (!bar) return;
    var ticking = false;

    function update() {
      var doc = document.documentElement;
      var max = doc.scrollHeight - doc.clientHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.pageYOffset / max)) : 0;
      bar.style.transform = 'scaleX(' + ratio + ')';
      ticking = false;
    }

    function onScroll() {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
  }

  function init() {
    initCodeBlocks();
    initReadingProgress();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
