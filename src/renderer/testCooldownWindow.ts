function getCircle(id) {
  const e = $(`circle.circle_animation${id ? '#' + id : ''}`);
  console.log(e);
  return e;
}

function start(id, cooldownTimeMs) {
  const updateIntervalMs = 100;
  const radius = '45';
  const circumference = Math.round(Math.PI * 2 * Number(radius));
  console.log(`circumference = ${circumference}`);

  // const r = document.querySelector(':root');
  // r.style.setProperty('--circle-radius', radius);
  const circle = getCircle(id);

  circle.attr('r', radius);
  circle.css('stroke-dasharray', circumference);


  const count = +cooldownTimeMs / updateIntervalMs;
  const initialOffset = circumference;
  const i = 1;

  circle.css('stroke-dashoffset', initialOffset - (1 * (initialOffset / count)));

  const interval = setInterval(function() {
    circle.css('transition', `all ${updateIntervalMs / 1000}s linear`);
    // $('h2').text(i);
    if (i == count) {
      clearInterval(interval);
      return;
    }
    circle.css('stroke-dashoffset', initialOffset - ((i + 1) * (initialOffset / count)));
    i++;
  }, updateIntervalMs);
}

function test() {
  console.log(`test`);
  // const e = $('.cooldownCircle > svg > circle');
  // e.attr('transform', 'scale(0.5,0.5)');


  start('cd1', 5000);
  start('cd2', 10000);
  start('cd3', 35000);
}

$(document).ready(function() {
  test();
});
