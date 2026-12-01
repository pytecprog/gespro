<?php
// Prepara los iconos de la app desde icono-fuente.png.
//
// El original trae el icono redondeado sobre fondo blanco. Ese blanco hay que
// sacarlo: Android aplica su propia mascara al icono adaptativo y recortaria
// las esquinas blancas dejandolas a la vista.
//
// Se recorren las filas y columnas desde cada borde hacia adentro,
// reemplazando el blanco hasta topar con el primer pixel del icono. Asi no se
// tocan las lineas blancas del dibujo, que estan rodeadas de oscuro.
//
// Uso: php iconos-app.php <origen.png> <carpeta-destino>

list($_, $origen, $destino) = array_pad($argv, 3, null);
if (!$origen || !$destino) { fwrite(STDERR, "faltan argumentos\n"); exit(1); }
@mkdir($destino, 0777, true);

$src = imagecreatefrompng($origen);
$w = imagesx($src); $h = imagesy($src);

// Umbral alto a proposito: el borde del original no es blanco puro sino una
// sombra gris que se degrada. Con un umbral estricto quedaba un halo claro
// pegado al borde inferior. No hay riesgo para las lineas blancas del dibujo:
// el barrido se detiene en cuanto toca el cuerpo oscuro del icono, que es
// mucho mas oscuro que esto.
$claro = function ($rgb) {
    return (($rgb >> 16) & 0xFF) > 150 && (($rgb >> 8) & 0xFF) > 150 && ($rgb & 0xFF) > 150;
};

// El cuerpo del icono tiene un degradado, asi que rellenar con un color plano
// dejaba un marco visible. En vez de eso se extiende hacia afuera el color del
// propio borde: cada fila y columna continua el tono con el que termina, y la
// union no se nota.
$pintadas = 0;

// Barrido horizontal
for ($y = 0; $y < $h; $y++) {
    $x = 0;
    while ($x < $w && $claro(imagecolorat($src, $x, $y))) { $x++; }
    if ($x > 0 && $x < $w) {
        $c = imagecolorat($src, $x, $y);
        for ($i = 0; $i < $x; $i++) { imagesetpixel($src, $i, $y, $c); $pintadas++; }
    }
    $x = $w - 1;
    while ($x >= 0 && $claro(imagecolorat($src, $x, $y))) { $x--; }
    if ($x < $w - 1 && $x >= 0) {
        $c = imagecolorat($src, $x, $y);
        for ($i = $x + 1; $i < $w; $i++) { imagesetpixel($src, $i, $y, $c); $pintadas++; }
    }
}
// Barrido vertical, para las esquinas que el horizontal no alcanza
for ($x = 0; $x < $w; $x++) {
    $y = 0;
    while ($y < $h && $claro(imagecolorat($src, $x, $y))) { $y++; }
    if ($y > 0 && $y < $h) {
        $c = imagecolorat($src, $x, $y);
        for ($i = 0; $i < $y; $i++) { imagesetpixel($src, $x, $i, $c); $pintadas++; }
    }
    $y = $h - 1;
    while ($y >= 0 && $claro(imagecolorat($src, $x, $y))) { $y--; }
    if ($y < $h - 1 && $y >= 0) {
        $c = imagecolorat($src, $x, $y);
        for ($i = $y + 1; $i < $h; $i++) { imagesetpixel($src, $x, $i, $c); $pintadas++; }
    }
}
echo "pixeles de fondo reemplazados: $pintadas\n";

// Para el fondo plano del icono adaptativo se toma el centro del cuerpo, que
// es el tono medio del degradado.
$fondo = imagecolorat($src, intdiv($w, 2), intdiv($h, 2));
$fr = ($fondo >> 16) & 0xFF; $fg = ($fondo >> 8) & 0xFF; $fb = $fondo & 0xFF;
// Si el centro cayo sobre el dibujo (claro), se usa el gris oscuro de la marca.
if ($fr > 120 && $fg > 120 && $fb > 120) { $fr = 0x20; $fg = 0x24; $fb = 0x2B; }
echo sprintf("fondo plano: #%02X%02X%02X\n", $fr, $fg, $fb);

// Lienzo cuadrado, que es lo que espera @capacitor/assets.
//
// $alfa recorta el fondo oscuro del icono y deja solo el dibujo. Es para el
// foreground del icono adaptativo: si llevara el cuerpo oscuro, el lanzador
// recortaria ese cuadrado redondeado dentro de su propio circulo y se veria
// un borde encajado. Dejando solo el dibujo sobre transparente, el color
// plano de icon-background.png hace de fondo y el borde desaparece.
function guardar($src, $w, $h, $lado, $escala, $fr, $fg, $fb, $alfa, $ruta) {
    $im = imagecreatetruecolor($lado, $lado);
    imagealphablending($im, false);
    imagesavealpha($im, true);
    $base = $alfa
        ? imagecolorallocatealpha($im, 0, 0, 0, 127)
        : imagecolorallocate($im, $fr, $fg, $fb);
    imagefilledrectangle($im, 0, 0, $lado, $lado, $base);
    imagealphablending($im, true);

    $n = (int) round($lado * $escala);
    $off = (int) (($lado - $n) / 2);
    imagecopyresampled($im, $src, $off, $off, 0, 0, $n, $n, $w, $h);

    if ($alfa) {
        imagealphablending($im, false);
        $transp = imagecolorallocatealpha($im, 0, 0, 0, 127);
        for ($y = 0; $y < $lado; $y++) {
            for ($x = 0; $x < $lado; $x++) {
                $c = imagecolorat($im, $x, $y);
                if ((($c >> 24) & 0x7F) === 127) continue;   // ya transparente
                $r = ($c >> 16) & 0xFF; $g = ($c >> 8) & 0xFF; $b = $c & 0xFF;
                // Se conserva lo que forma parte del dibujo y nada mas:
                //   - blanco o gris claro: las lineas y la cuadricula
                //   - naranja: mucho mas rojo que azul
                // Filtrar por luminancia a secas no servia: el gris del cuerpo
                // llega a tonos medios y dejaba arcos sucios en las esquinas.
                $esClaro   = (0.299 * $r + 0.587 * $g + 0.114 * $b) > 170;
                $esNaranja = ($r - $b) > 60 && $r > $g && $g > $b;
                if (!$esClaro && !$esNaranja) {
                    imagesetpixel($im, $x, $y, $transp);
                }
            }
        }
        imagesavealpha($im, true);
    }

    imagepng($im, $ruta, 9);
    imagedestroy($im);
    echo "  ", basename($ruta), "\n";
}

// icon.png: el icono completo, sin margen extra
guardar($src, $w, $h, 1024, 1.0, $fr, $fg, $fb, false, "$destino/icon.png");
// background: color plano del propio icono
guardar($src, $w, $h, 1024, 0.0, $fr, $fg, $fb, false, "$destino/icon-background.png");
// foreground: el dibujo ocupa ~78% del icono, y debe caber en el 66% central
// del lienzo (la zona segura del icono adaptativo). De ahi 0.66/0.78 = 0.85.
guardar($src, $w, $h, 1024, 0.85, $fr, $fg, $fb, true, "$destino/icon-foreground.png");
// splash: el icono pequeno y centrado sobre el fondo
guardar($src, $w, $h, 2732, 0.22, $fr, $fg, $fb, false, "$destino/splash.png");
guardar($src, $w, $h, 2732, 0.22, $fr, $fg, $fb, false, "$destino/splash-dark.png");
