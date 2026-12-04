(() => {
	'use strict';

	const SITE_ROOT = new URL('/', window.location.origin);
	const CONFIG_URL = '/site.json';

	function resolve_asset(path) {
		return new URL(path, SITE_ROOT).href;
	}

	const text_cache = new Map();
	const script_cache = new Map();
	const loaded_styles = new Set();

	let config;
	let app;
	let render_number = 0;

	const normalise_path = (path) => {
		const pathname = String(path || '/').split(/[?#]/, 1)[0] || '/';
		const leading = pathname.startsWith('/') ? pathname : `/${pathname}`;
		return leading === '/' ? '/' : `${leading.replace(/\/+$/, '')}/`;
	};

	async function fetch_text(url) {
		if (!text_cache.has(url)) {
			const request = fetch(resolve_asset(url)).then((response) => {
				if (!response.ok) throw new Error(`could not load ${url} (${response.status})`);
				return response.text();
			}).catch((error) => {
				text_cache.delete(url);
				throw error;
			});
			text_cache.set(url, request);
		}
		return text_cache.get(url);
	}

	function escape_html(value) {
		return String(value ?? '').replace(/[&<>"']/g, (char) => ({
			'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
		})[char]);
	}

	function get_value(object, path) {
		return path.split('.').reduce((value, key) => value == null ? undefined : value[key], object);
	}

	function replace_tags(html) {
	    const replacements = window.U || {};

	    return html.replace(/\[\[([\w.-]+)\]\]/g, (match, key) => {
	        if (!Object.prototype.hasOwnProperty.call(replacements, key)) {
	            return match;
	        }

	        return String(replacements[key] ?? '').replace(/[&<>"']/g, char => ({
	            '&': '&amp;',
	            '<': '&lt;',
	            '>': '&gt;',
	            '"': '&quot;',
	            "'": '&#39;'
	        })[char]);
	    });
	}

	function interpolate(html, context) {
		html = replace_tags(html);
		return html.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, path) => escape_html(get_value(context, path) ?? ''));
	}

	// Supported conditions: {"param":"show","equals":true}, {"param":"show","notEquals":false}, {"param":"show","exists":true}
	function condition_matches(condition, context) {
		if (!condition) return true;

		const value = get_value(context.params, condition.param || '');

		if (Object.hasOwn(condition, 'equals')) return value === condition.equals;
		if (Object.hasOwn(condition, 'notEquals')) return value !== condition.notEquals;
		if (Object.hasOwn(condition, 'exists')) return (value !== undefined) === condition.exists;

		return Boolean(value);
	}

	function resolve_layout(name, seen = new Set()) {
		const layouts = config.layouts || {};
		const selected = layouts[name] || (name === 'default' ? config.layout : null);
		if (!selected) throw new Error(`unknown layout: ${name}`);
		if (seen.has(name)) throw new Error(`circular layout inheritance: ${name}`);
		seen.add(name);
		const parent = selected.extends ? resolve_layout(selected.extends, seen) : {};
		return { ...parent, ...selected };
	}

	function add_styles(styles) {
		(Array.isArray(styles) ? styles : styles ? [styles] : []).forEach((href) => {
			if (loaded_styles.has(href)) return;
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = resolve_asset(href);
			link.dataset.runtimeStyle = href;
			document.head.append(link);
			loaded_styles.add(href);
		});
	}

	function load_script(src) {
		if (!script_cache.has(src)) {
			const promise = new Promise((resolve, reject) => {
				const script = document.createElement('script');
				script.src = resolve_asset(src);
				script.async = false;
				script.onload = resolve;
				script.onerror = () => reject(new Error(`could not load script ${src}`));
				document.body.append(script);
			}).catch((error) => {
				script_cache.delete(src);
				throw error;
			});
			script_cache.set(src, promise);
		}
		return script_cache.get(src);
	}

	function build_nav(items) {
		const list = document.createElement('ul');
		list.className = 'nav-list';
		items.forEach((item) => {
			const li = document.createElement('li');
			li.className = item.children?.length ? 'nav-item has-children' : 'nav-item';
			const link = document.createElement('a');
			link.href = item.url;
			link.textContent = item.label;
			if (item.children?.length) {
				const toggle = document.createElement('button');
				toggle.className = 'dropdown-toggle';
				toggle.type = 'button';
				toggle.setAttribute('aria-label', `Toggle ${item.label} submenu`);
				toggle.setAttribute('aria-expanded', 'false');
				toggle.textContent = '▾';
				toggle.addEventListener('click', () => {
					const open = li.classList.toggle('open');
					toggle.setAttribute('aria-expanded', String(open));
				});
				li.append(link, toggle, build_nav(item.children));
			} else li.append(link);
			list.append(li);
		});
		return list;
	}

	function update_active_nav(path) {
		document.querySelectorAll('[data-site-nav] a').forEach((link) => {
			const active = normalise_path(new URL(link.href).pathname) === path;
			if (active) link.setAttribute('aria-current', 'page');
			else link.removeAttribute('aria-current');
		});
	}

	function set_meta(name, content, attribute = 'name') {
		let element = document.head.querySelector(`meta[${attribute}="${CSS.escape(name)}"]`);
		if (!content) {
			element?.remove();
			return;
		}
		if (!element) {
			element = document.createElement('meta');
			element.setAttribute(attribute, name);
			document.head.append(element);
		}
		element.content = content;
	}

	function apply_meta(page, path) {
		const meta = page.meta || {};
		const title = meta.title || `${page.title || config.title} | ${config.title}`;
		document.title = title;
		set_meta('description', meta.description || config.description);
		set_meta('og:title', meta.og_title || title, 'property');
		set_meta('og:description', meta.og_description || meta.description || config.description, 'property');
		set_meta('og:type', meta.og_type || 'website', 'property');
		set_meta('og:image', meta.og_image ? resolve_asset(meta.og_image) : '', 'property');

		const canonical_url = meta.canonical || `${location.origin}${path}`;
		let canonical = document.head.querySelector('link[rel="canonical"]');
		if (!canonical) {
			canonical = document.createElement('link');
			canonical.rel = 'canonical';
			document.head.append(canonical);
		}
		canonical.href = canonical_url;
		set_meta('robots', meta.robots || '');
	}

	async function render() {
		const this_render = ++render_number;
		const path = normalise_path(location.pathname);
		const page = config.pages.find((candidate) => normalise_path(candidate.path) === path) || { ...config.not_found, meta: config.not_found?.meta || {} };
		const query = Object.fromEntries(new URLSearchParams(location.search));
		const page_context = {
			site: { title: config.title, description: config.description || '' },
			page: { ...page, path },
			query,
			params: page.params || {}
		};

		try {
			document.dispatchEvent(new CustomEvent('site:before-render', { detail: { path, page } }));
			const layout = resolve_layout(page.layout || config.default_layout || 'default');
			add_styles(config.styles);
			add_styles(page.css);

			const header_url = layout.header;
			const footer_url = layout.footer;
			if (!header_url || !footer_url) throw new Error('layout must define header and footer fragments');

			const section_entries = (page.sections || []).filter((entry) => {
				const descriptor = typeof entry === "string" ? { src: entry } : entry;
				return condition_matches(descriptor.when, {
					...page_context,
					params: { ...page_context.params, ...(descriptor.params || {}) }
				});
			});

			const fragment_urls = [header_url, ...section_entries.map((entry) => typeof entry === "string" ? entry : entry.src), footer_url];
			const fragments = await Promise.all(fragment_urls.map(fetch_text));
			if (this_render !== render_number) return;

			const header = document.createElement('header');
			header.className = `site-header${layout.header_class ? ` ${layout.header_class}` : ''}`;
			header.innerHTML = interpolate(fragments[0], page_context);

			const main = document.createElement('main');
			main.id = 'page-content';

			const rendered_sections = [];
			for (let i = 0; i < section_entries.length; i++) {
				const entry = typeof section_entries[i] === 'string' ? { src: section_entries[i] } : section_entries[i];
				const context = {
					...page_context,
					params: { ...page_context.params, ...(entry.params || {}) }
				};
				rendered_sections.push(interpolate(fragments[i + 1], context));
				add_styles(entry.css);
			}

			main.innerHTML = rendered_sections.join("\n");

			const footer = document.createElement('footer');
			footer.className = `site-footer${layout.footer_class ? ` ${layout.footer_class}` : ''}`;
			footer.innerHTML = interpolate(fragments[fragments.length - 1], page_context);

			app.replaceChildren(header, main, footer);
			const nav_host = header.querySelector('[data-site-nav]');
			if (nav_host) nav_host.replaceChildren(build_nav(config.navigation || []));

			apply_meta(page, path);
			update_active_nav(path);
			await Promise.all((page.scripts || []).map(load_script));
			if (this_render !== render_number) return;

			const detail = { path, page, query, params: page.params || {} };
			document.dispatchEvent(new CustomEvent('site:page-rendered', { detail }));
			document.dispatchEvent(new CustomEvent('site:after-render', { detail }));

			if (location.hash) {
				requestAnimationFrame(() => document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView());
			}
			else {
				document.body.classList.remove('loading');
				window.scrollTo(0, 0);
			}
		}
		catch (error) {
			if (this_render !== render_number) return;
			console.error(error);
			app.innerHTML = `<main class="error"><h1>unable to load page</h1><p>${escape_html(error.message)}</p></main>`;
		}
	}

	document.addEventListener('click', (event) => {
		const link = event.target.closest('a[href]');
		if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
		const url = new URL(link.href, location.href);
		if (url.origin !== location.origin || url.pathname.includes('.')) return;
		event.preventDefault();
		const next_url = url.pathname + url.search + url.hash;
		if (next_url !== location.pathname + location.search + location.hash) {
			history.pushState({}, '', next_url);
			render();
		}
	});

	window.addEventListener('popstate', render);

	async function start() {
		app = document.querySelector('#app');
		try {
			config = JSON.parse(await fetch_text(CONFIG_URL));
			await render();
		}
		catch (error) {
			console.error(error);
			app.innerHTML = `<main class="error"><h1>site configuration error</h1><p>${escape_html(error.message)}</p></main>`;
		}
	}

	start();
})();

// eof