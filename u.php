<?php

// umbra by nullstep

define('_U', [
	'year' => date('Y'),
	'site_name' => 'Nozzle Studio',
	'telephone' => '01234 567890'
]);

$config = json_decode(file_get_contents('u.json'), true);
$pages = $config['pages'];
$path = $_SERVER['REQUEST_URI'];

switch ($path) {
	case '/robots.txt': {
		header('Content-Type: text/plain; charset=utf-8');
		echo "User-agent: *\nDisallow:\nSitemap: https://{$config['domain']}/sitemap.xml\nAgentmap: https://{$config['domain']}/ard.json";
		die;
	}
	case '/sitemap.xml': {
		header('Content-Type: application/xml; charset=utf-8');
		$urls = '';

		if (count($pages)) {
			foreach ($pages as $p) {
				$urls .= '<url><loc>https://' . $config['domain'] . $p['path'] . '</loc></url>';
			}
		}

		echo <<<HTML
		<?xml version="1.0" encoding="UTF-8"?>
		<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
			{$urls}
		</urlset>
		HTML;
		die;
	}
	case '/llms.txt': {
		header('Content-Type: text/plain; charset=utf-8');
		header('Access-Control-Allow-Origin: *');
		echo "# {$config['title']}\n> {$config['description']}\nBase URL: https://{$config['domain']}/\n";
		die;
	}
	case '/ard.json': {
		header('Content-Type: application/json; charset=utf-8');
		header('Access-Control-Allow-Origin: *');

		// TODO: output json

		die;
	}
}

$index = array_search($path, array_column($pages, 'path'));
$page = $index !== false ? $pages[$index] : $config['not_found'];
$meta = $page['meta'] ?? '';
$url = 'https://' . rtrim($config['domain'], '/') . ($page['path'] ?? '/');
$json = json_encode(_U, JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_HEX_AMP);

function render() {
	global $config;

	if (!$config) {
		echo '<p>no config file</p>';
		return;
	}

	$path = '/' . trim(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '', '/') . '/';
	$path = $path === '//' ? '/' : $path;

	$page = null;

	foreach ($config['pages'] as $candidate) {
		$check = '/' . trim($candidate['path'], '/') . '/';
		$check = $check === '//' ? '/' : $check;

		if ($check === $path) {
			$page = $candidate;
			break;
		}
	}

	$page ??= $config['not_found'] ?? [];

	$layout_name = $page['layout'] ?? $config['default_layout'] ?? 'default';
	$layout = [];

	while ($layout_name && isset($config['layouts'][$layout_name])) {
		$current = $config['layouts'][$layout_name];
		$layout = array_merge($current, $layout);
		$layout_name = $current['extends'] ?? null;
	}

	$context = [
		'site' => [
			'title' => $config['title'] ?? '',
			'description' => $config['description'] ?? ''
		],
		'page' => array_merge($page, ['path' => $path]),
		'query' => $_GET,
		'params' => $page['params'] ?? []
	];

	$root = __DIR__;

	$load = function($file) use ($root) {
		$file = $root . '/' . ltrim($file, '/');
		return is_file($file) ? file_get_contents($file) : '';
	};


	$replace_tags = function($html) {
		return preg_replace_callback(
			'/\[\[([\w.-]+)\]\]/',
			function($match) {
				if (!array_key_exists($match[1], _U)) {
					return $match[0];
				}

				return htmlspecialchars(
					(string) _U[$match[1]],
					ENT_QUOTES | ENT_SUBSTITUTE,
					'UTF-8'
				);
			},
			$html
		);
	};

	$interpolate = function($html, $data) use ($replace_tags) {
		$html = $replace_tags($html);

		return preg_replace_callback(
			'/\{\{\s*([\w.-]+)\s*\}\}/',
			function($match) use ($data) {
				$value = $data;

				foreach (explode('.', $match[1]) as $key) {
					$value = is_array($value) ? ($value[$key] ?? '') : '';
				}

				return htmlspecialchars(
					(string) $value,
					ENT_QUOTES | ENT_SUBSTITUTE,
					'UTF-8'
				);
			},
			$html
		);
	};

	$matches = function($condition, $params) {
		if (!$condition) return true;

		$value = $params[$condition['param'] ?? ''] ?? null;

		if (array_key_exists('equals', $condition))
			return $value === $condition['equals'];

		if (array_key_exists('notEquals', $condition))
			return $value !== $condition['notEquals'];

		if (array_key_exists('exists', $condition))
			return isset($params[$condition['param'] ?? '']) === $condition['exists'];

		return (bool) $value;
	};

	$header = $load($layout['header'] ?? '');
	$header_class = $layout['header_class'] ?? '';

	$html = '<header class="site-header ' . htmlspecialchars($header_class) . '">';
	$html .= $interpolate($header, $context);
	$html .= '</header>';

	$html .= '<main id="page-content">';

	foreach ($page['sections'] ?? [] as $section) {
		if (is_string($section)) {
			$section = ['src' => $section];
		}

		$params = array_merge($context['params'], $section['params'] ?? []);

		if (!$matches($section['when'] ?? null, $params)) {
			continue;
		}

		$section_context = $context;
		$section_context['params'] = $params;

		$html .= $interpolate($load($section['src']), $section_context);
	}

	$html .= '</main>';

	$footer = $load($layout['footer'] ?? '');
	$footer_class = $layout['footer_class'] ?? '';

	$html .= '<footer class="site-footer ' . htmlspecialchars($footer_class) . '">';
	$html .= $interpolate($footer, $context);
	$html .= '</footer>';

	$html = preg_replace_callback(
		'/<(pre|textarea)\b[^>]*>.*?<\/\1\s*>|>\s+</is',
		function ($match) {
			return $match[0][0] === '<' && preg_match('/^<(pre|textarea)\b/i', $match[0]) ? $match[0] : '><';
		},
		$html
	);

	echo trim($html) . "\n";
}

$nonce = base64_encode(random_bytes(16));

header("Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-{$nonce}' 'strict-dynamic'; style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; img-src 'self' data:; font-src 'self' https://cdnjs.cloudflare.com https://fonts.gstatic.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests");
header("Strict-Transport-Security: max-age=31536000; includeSubDomains", true);
header("X-Content-Type-Options: nosniff", true);
header("X-Frame-Options: DENY", true);
header("Referrer-Policy: strict-origin-when-cross-origin", true);
header("Permissions-Policy: geolocation=(), camera=(), microphone=()", true);

?>
<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<meta name="description" content="<?php echo $meta['description'] ?? ''; ?>">
	<title><?php echo $page['title'] . ' | ' . $config['title']; ?></title>
	<link rel="icon" type="image/x-icon" href="/img/favicon.ico">
	<link id="fa" rel="preload" as="style" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/7.3.1/css/all.min.css">
	<style>body.loading { visibility: hidden; }</style>
	<script nonce="<?php echo $nonce; ?>">window.U = <?php echo $json; ?>;const l = document.getElementById('fa'); l.onload = () => { l.rel = 'stylesheet'; };</script>
	<script defer nonce="<?php echo $nonce; ?>" src="/u.js"></script>
	<meta property="og:title" content="<?php echo $meta['og_title'] ?? $page['title']; ?>">
	<meta property="og:description" content="<?php echo $meta['og_description'] ?? $meta['description'] ?? ''; ?>">
	<meta property="og:type" content="<?php echo $meta['og_type'] ?? ''; ?>">
	<meta property="og:image" content="<?php echo $meta['og_image'] ?? ''; ?>">
<?php echo ($index !== false) ? "\t" . '<link rel="canonical" href="' . $url . '">' . "\n" : ''; ?>
<?php echo (isset($meta['robots'])) ? "\t" . '<meta property="robots" content="' . $meta['robots'] . '">' . "\n" : ''; ?>
</head>
<body class="loading">
	<div id="u">
		<?php render(); ?>
	</div>
</body>
</html>