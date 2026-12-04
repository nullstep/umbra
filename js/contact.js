document.addEventListener('site:page-rendered', (event) => {
	if (event.detail.path !== '/contact/') return;
	const heading = document.querySelector('#page-content h1');
	if (heading) heading.dataset.initialised = 'true';
});
