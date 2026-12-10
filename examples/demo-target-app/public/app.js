// 示例应用的浏览器端脚本。不使用框架，所有用户数据都通过 textContent 写入页面，不拼接 HTML。
(function () {
  'use strict';

  var EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)*\.[a-z]{2,}$/i;
  var ROLE_TEXT = { admin: '管理员', manager: '经理', viewer: '只读' };
  var STATUS_TEXT = { active: '启用', disabled: '停用' };
  var state = { me: null, page: 1, q: '' };
  var main = document.getElementById('main');

  /** 创建元素：attrs 只设置属性，children 为字符串时作为文本节点。 */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === false || value === null || value === undefined) return;
      if (key === 'text') node.textContent = value;
      else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function api(method, path, body) {
    var init = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return fetch(path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (res.status === 401 && path !== '/api/login') {
          state.me = null;
          location.hash = '#/login';
        }
        return { status: res.status, ok: res.ok, data: data };
      });
    });
  }

  function toast(text) {
    var node = document.getElementById('toast');
    node.textContent = text;
    node.classList.add('show');
    setTimeout(function () { node.classList.remove('show'); }, 2500);
  }

  function renderTopbar() {
    var bar = document.getElementById('topbar');
    bar.hidden = !state.me;
    document.getElementById('current-user').textContent = state.me ? state.me.name + '（' + ROLE_TEXT[state.me.role] + '）' : '';
  }

  function route() {
    var hash = location.hash || '#/users';
    document.getElementById('nav').classList.remove('open');
    document.getElementById('menu-toggle').setAttribute('aria-expanded', 'false');
    renderTopbar();
    if (!state.me && hash !== '#/login') { location.hash = '#/login'; return; }
    if (hash === '#/login') return renderLogin();
    if (hash === '#/users/new') return renderCreate();
    return renderUsers();
  }

  function renderLogin() {
    var error = el('div', { class: 'field-error', role: 'alert', 'data-testid': 'login-error' });
    var username = el('input', { id: 'username', name: 'username', autocomplete: 'username', required: true });
    var password = el('input', { id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
    var submit = el('button', { type: 'submit', class: 'primary', text: '登录' });
    var form = el('form', {
      class: 'card login',
      'aria-label': '登录',
      onsubmit: function (event) {
        event.preventDefault();
        error.textContent = '';
        submit.disabled = true;
        api('POST', '/api/login', { username: username.value, password: password.value }).then(function (res) {
          submit.disabled = false;
          if (res.ok) {
            state.me = res.data.user;
            state.page = 1;
            state.q = '';
            // 只在 hash 不变时手动渲染，避免 hashchange 再渲染一次导致列表接口被请求两次
            if (location.hash === '#/users') route();
            else location.hash = '#/users';
          } else {
            error.textContent = (res.data && res.data.message) || '登录失败';
          }
        }, function () {
          submit.disabled = false;
          error.textContent = '网络错误，请重试';
        });
      },
    }, [
      el('h1', { text: '登录' }),
      el('div', { class: 'field' }, [el('label', { for: 'username', text: '用户名' }), username]),
      el('div', { class: 'field' }, [el('label', { for: 'password', text: '密码' }), password]),
      error,
      submit,
    ]);
    main.replaceChildren(form);
    username.focus();
  }

  function canManageStatus() { return state.me && (state.me.role === 'admin' || state.me.role === 'manager'); }

  function renderUsers() {
    var search = el('input', { id: 'search', type: 'search', name: 'q', value: state.q, placeholder: '姓名或邮箱' });
    var toolbar = el('form', {
      class: 'toolbar',
      role: 'search',
      onsubmit: function (event) {
        event.preventDefault();
        state.q = search.value;
        state.page = 1;
        loadUsers();
      },
    }, [
      el('label', { for: 'search', text: '查询' }),
      search,
      el('button', { type: 'submit', text: '查询' }),
      el('span', { class: 'spacer' }),
      state.me.role === 'admin' ? el('a', { href: '#/users/new', class: 'button primary', text: '新建用户' }) : null,
    ]);
    var body = el('div', { 'data-testid': 'users-body' }, [el('p', { text: '加载中…' })]);
    main.replaceChildren(el('section', { 'aria-label': '用户管理' }, [el('h1', { text: '用户管理' }), toolbar, body]));

    function loadUsers() {
      body.replaceChildren(el('p', { text: '加载中…' }));
      var query = '?page=' + state.page + (state.q ? '&q=' + encodeURIComponent(state.q) : '');
      api('GET', '/api/users' + query).then(function (res) {
        if (res.status === 401) return;
        if (!res.ok) return showLoadError((res.data && res.data.message) || '请求失败');
        body.replaceChildren(renderTable(res.data, loadUsers));
      }, function () { showLoadError('网络错误'); });
    }

    function showLoadError(message) {
      body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, [
        el('span', { text: '用户列表加载失败：' + message }),
        el('button', { type: 'button', text: '重试', onclick: loadUsers }),
      ]));
    }

    loadUsers();
  }

  function renderTable(data, reload) {
    var pages = Math.max(1, Math.ceil(data.total / data.pageSize));
    var rows = data.items.map(function (user) {
      var action = null;
      if (canManageStatus() && user.id !== state.me.id) {
        var next = user.status === 'active' ? 'disabled' : 'active';
        action = el('button', {
          type: 'button',
          text: next === 'disabled' ? '停用' : '启用',
          'aria-label': (next === 'disabled' ? '停用 ' : '启用 ') + user.name,
          onclick: function () {
            api('POST', '/api/users/' + user.id + '/status', { status: next }).then(function (res) {
              if (res.ok) { toast('已' + STATUS_TEXT[next] + '：' + user.name); reload(); }
              else if (res.status !== 401) toast((res.data && res.data.message) || '操作失败');
            });
          },
        });
      }
      return el('tr', { 'data-testid': 'user-row' }, [
        el('td', { 'data-label': '姓名', 'data-testid': 'user-name', text: user.name }),
        el('td', { 'data-label': '邮箱', text: user.email }),
        el('td', { 'data-label': '角色', text: ROLE_TEXT[user.role] }),
        el('td', { 'data-label': '状态' }, [el('span', { class: 'badge ' + user.status, 'data-testid': 'user-status', text: STATUS_TEXT[user.status] })]),
        el('td', { 'data-label': '操作' }, [action]),
      ]);
    });
    var table = el('table', { class: 'user-table', 'aria-label': '用户列表' }, [
      el('thead', {}, [el('tr', {}, ['姓名', '邮箱', '角色', '状态', '操作'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
      el('tbody', {}, rows),
    ]);
    var go = function (page) { return function () { state.page = page; reload(); }; };
    var pager = el('div', { class: 'pager' }, [
      el('span', { 'data-testid': 'total', text: '共 ' + data.total + ' 条' }),
      el('button', { type: 'button', text: '上一页', disabled: state.page <= 1, onclick: go(state.page - 1) }),
      el('span', { 'data-testid': 'page-info', text: '第 ' + state.page + ' / ' + pages + ' 页' }),
      el('button', { type: 'button', text: '下一页', disabled: state.page >= pages, onclick: go(state.page + 1) }),
    ]);
    var empty = data.items.length === 0 ? el('p', { 'data-testid': 'empty', text: '没有符合条件的用户' }) : null;
    return el('div', {}, [empty || table, pager]);
  }

  function renderCreate() {
    if (state.me.role !== 'admin') { location.hash = '#/users'; return; }
    var errors = {};
    var submitted = false;
    var fields = {
      name: el('input', { id: 'name', name: 'name', maxlength: '50' }),
      email: el('input', { id: 'email', name: 'email', type: 'text', inputmode: 'email' }),
      role: el('select', { id: 'role', name: 'role' }, [
        el('option', { value: '', text: '请选择' }),
        el('option', { value: 'admin', text: '管理员' }),
        el('option', { value: 'manager', text: '经理' }),
        el('option', { value: 'viewer', text: '只读' }),
      ]),
    };
    ['name', 'email', 'role'].forEach(function (key) {
      errors[key] = el('div', { class: 'field-error', id: key + '-error', 'data-testid': key + '-error', 'aria-live': 'polite' });
      fields[key].setAttribute('aria-describedby', key + '-error');
    });

    function setError(key, message) {
      errors[key].textContent = message;
      if (message) fields[key].setAttribute('aria-invalid', 'true');
      else fields[key].removeAttribute('aria-invalid');
    }
    function check(key) {
      var value = fields[key].value.trim();
      if (key === 'name') return value ? '' : '请输入姓名';
      if (key === 'email') return EMAIL.test(value) ? '' : '邮箱格式不正确';
      return value ? '' : '请选择角色';
    }
    // 第一次提交后，字段修改时实时更新错误提示
    fields.name.addEventListener('input', function () { if (submitted) setError('name', check('name')); });
    fields.email.addEventListener('input', function () {
      if (!submitted) return;
      /* @defect kd-07 */ if (check('email')) setError('email', check('email')); /* @else */ setError('email', check('email')); /* @end */
    });
    fields.role.addEventListener('change', function () { if (submitted) setError('role', check('role')); });

    var formError = el('div', { class: 'field-error', role: 'alert' });
    var save = el('button', { type: 'submit', class: 'primary', text: '保存' });
    var form = el('form', {
      class: 'card',
      'aria-label': '新建用户',
      novalidate: true,
      onsubmit: function (event) {
        event.preventDefault();
        submitted = true;
        formError.textContent = '';
        var invalid = false;
        ['name', 'email', 'role'].forEach(function (key) {
          var message = check(key);
          setError(key, message);
          if (message) invalid = true;
        });
        if (invalid) return;
        save.disabled = true;
        api('POST', '/api/users', { name: fields.name.value, email: fields.email.value, role: fields.role.value }).then(function (res) {
          save.disabled = false;
          if (res.ok) {
            toast('已创建用户：' + res.data.user.name);
            state.page = 1;
            state.q = '';
            location.hash = '#/users';
          } else if (res.status === 400 && res.data && res.data.errors) {
            Object.keys(res.data.errors).forEach(function (key) { if (errors[key]) setError(key, res.data.errors[key]); });
          } else if (res.status !== 401) {
            formError.textContent = (res.data && res.data.message) || '保存失败';
          }
        }, function () {
          save.disabled = false;
          formError.textContent = '网络错误，请重试';
        });
      },
    }, [
      el('h1', { text: '新建用户' }),
      el('div', { class: 'field' }, [el('label', { for: 'name', text: '姓名' }), fields.name, errors.name]),
      el('div', { class: 'field' }, [el('label', { for: 'email', text: '邮箱' }), fields.email, errors.email]),
      el('div', { class: 'field' }, [el('label', { for: 'role', text: '角色' }), fields.role, errors.role]),
      formError,
      el('div', { class: 'toolbar' }, [save, el('a', { href: '#/users', text: '取消' })]),
    ]);
    main.replaceChildren(form);
    fields.name.focus();
  }

  document.getElementById('menu-toggle').addEventListener('click', function () {
    var nav = document.getElementById('nav');
    var open = nav.classList.toggle('open');
    this.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.getElementById('logout').addEventListener('click', function () {
    api('POST', '/api/logout').then(function () {
      state.me = null;
      if (location.hash === '#/login') route();
      else location.hash = '#/login';
    });
  });
  window.addEventListener('hashchange', route);

  api('GET', '/api/me').then(function (res) {
    state.me = res.ok ? res.data.user : null;
    // 未登录时 api() 可能已触发一次 hashchange；登录页重复渲染不会请求接口，因此这里总是渲染一次
    route();
  }, function () { route(); });
})();
